#!/usr/bin/env node
/**
 * One-off / restore-safe cleanup & verification script for Earthfoam CRM:
 *   1. Detects duplicate active contact emails across crm_contacts and (with --apply)
 *      repoints crm_emails.matched_contact_id to the oldest/canonical contact and soft-deletes duplicates.
 *   2. Detects legacy 16-char hex Gmail thread keys in crm_emails and (with --apply)
 *      regroups them to unified RFC reply-header thread keys (rootRef || inReplyTo || rfcId || subj:...).
 *
 * Usage:
 *   node backend/scripts/cleanup-duplicates-and-threads.mjs          # dry-run (read-only)
 *   node backend/scripts/cleanup-duplicates-and-threads.mjs --apply  # apply changes in a transaction
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';

const APPLY = process.argv.includes('--apply');

function loadEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(k in process.env)) process.env[k] = v;
  }
}

function normalizeSubject(sub) {
  return String(sub || '')
    .replace(/^(\s*(re|fw|fwd)\s*:\s*)+/i, '')
    .trim()
    .toLowerCase()
    .slice(0, 120);
}

function computeSharedThreadKey(row) {
  const refs = String(row.references_header || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const rootRef = refs[0] || null;
  const inReplyTo = String(row.in_reply_to || '').trim() || null;
  const rfcId = String(row.rfc_message_id || '').trim() || null;
  if (rootRef) return rootRef.slice(0, 190);
  if (inReplyTo) return inReplyTo.slice(0, 190);
  if (rfcId) return rfcId.slice(0, 190);
  return `subj:${row.company_id || 0}:${normalizeSubject(row.subject)}`.slice(0, 190);
}

async function main() {
  loadEnv(path.resolve(process.cwd(), 'backend/.env'));
  loadEnv(path.resolve(process.cwd(), '.env'));

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });

  try {
    console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN (no writes)'}`);

    // 1. Duplicate active contact emails
    const [dupGroups] = await conn.query(
      `SELECT LOWER(TRIM(email)) AS norm_email, COUNT(*) AS cnt
       FROM crm_contacts
       WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> ''
       GROUP BY norm_email
       HAVING COUNT(*) > 1`,
    );
    console.log(`Duplicate active contact email groups: ${dupGroups.length}`);

    if (APPLY && dupGroups.length > 0) {
      await conn.beginTransaction();
      try {
        let softDeleted = 0;
        let repointed = 0;
        for (const g of dupGroups) {
          const [rows] = await conn.query(
            `SELECT id FROM crm_contacts
             WHERE deleted_at IS NULL AND LOWER(TRIM(email)) = ?
             ORDER BY (company_id IS NOT NULL) DESC, id ASC`,
            [g.norm_email],
          );
          if (rows.length < 2) continue;
          const keepId = rows[0].id;
          const dropIds = rows.slice(1).map((r) => r.id);
          const [r1] = await conn.query(
            `UPDATE crm_emails SET matched_contact_id = ? WHERE matched_contact_id IN (?)`,
            [keepId, dropIds],
          );
          repointed += r1.affectedRows || 0;
          const [r2] = await conn.query(
            `UPDATE crm_contacts SET deleted_at = NOW() WHERE id IN (?)`,
            [dropIds],
          );
          softDeleted += r2.affectedRows || 0;
        }
        await conn.commit();
        console.log(`Merged duplicates: ${softDeleted} contacts soft-deleted, ${repointed} emails repointed.`);
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    }

    // 2. Legacy 16-char hex Gmail thread keys
    const [legacyRows] = await conn.query(
      `SELECT id, company_id, subject, rfc_message_id, in_reply_to, references_header, thread_key
       FROM crm_emails
       WHERE thread_key REGEXP '^[0-9a-f]{16}$'`,
    );
    console.log(`Legacy hex-16 thread_key emails: ${legacyRows.length}`);

    if (APPLY && legacyRows.length > 0) {
      await conn.beginTransaction();
      try {
        let updated = 0;
        for (const row of legacyRows) {
          const nextKey = computeSharedThreadKey(row);
          if (nextKey && nextKey !== row.thread_key) {
            await conn.query(`UPDATE crm_emails SET thread_key = ? WHERE id = ?`, [nextKey, row.id]);
            updated++;
          }
        }
        await conn.commit();
        console.log(`Regrouped legacy emails: ${updated}`);
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
