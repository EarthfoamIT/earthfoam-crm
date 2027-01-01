#!/usr/bin/env node
/**
 * Read-only data-integrity audit script for Earthfoam CRM.
 * Reports:
 *   1. Duplicate active contact emails across crm_contacts (for manual review).
 *   2. Legacy 16-char hex Gmail thread keys remaining in crm_emails.
 *   3. Internal Earthfoam / CRM-user emails present in crm_contacts.
 *
 * Usage:
 *   node backend/scripts/audit-data-integrity.mjs
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';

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
    // 1. Duplicate active contact emails (read-only report for manual review)
    const [dupGroups] = await conn.query(
      `SELECT LOWER(TRIM(ct.email)) AS norm_email,
              COUNT(*) AS cnt,
              GROUP_CONCAT(
                CONCAT('#', ct.id, ' (company ', COALESCE(CAST(ct.company_id AS CHAR), 'NULL'), ': ', COALESCE(c.name, 'Unattached'), ')')
                ORDER BY ct.id ASC SEPARATOR '; '
              ) AS occurrences
       FROM crm_contacts ct
       LEFT JOIN crm_companies c ON c.id = ct.company_id
       WHERE ct.deleted_at IS NULL AND ct.email IS NOT NULL AND ct.email <> ''
       GROUP BY norm_email
       HAVING COUNT(*) > 1
       ORDER BY cnt DESC, norm_email ASC`,
    );
    console.log(`Duplicate active contact email groups: ${dupGroups.length}`);
    for (const g of dupGroups) {
      console.log(`  - ${g.norm_email} (${g.cnt}): ${g.occurrences}`);
    }

    // 2. Legacy 16-char hex Gmail thread keys
    const [hexRows] = await conn.query(
      `SELECT COUNT(DISTINCT thread_key) AS cnt
       FROM crm_emails
       WHERE thread_key REGEXP '^[0-9a-f]{16}$'`,
    );
    console.log(`Legacy hex-16 thread keys: ${hexRows[0]?.cnt ?? 0}`);

    // 3. Internal staff / CRM-user emails in crm_contacts
    const [internalRows] = await conn.query(
      `SELECT ct.id, ct.company_id, c.name AS company_name, ct.email
       FROM crm_contacts ct
       LEFT JOIN crm_companies c ON c.id = ct.company_id
       WHERE ct.deleted_at IS NULL
         AND (
           LOWER(SUBSTRING_INDEX(ct.email, '@', -1)) IN ('earthfoam.com', 'earthfoam.lk', 'hexagonasia.com')
           OR LOWER(TRIM(ct.email)) IN (
             SELECT LOWER(TRIM(email)) FROM crm_users WHERE email IS NOT NULL AND email <> ''
           )
         )
       ORDER BY ct.id DESC`,
    );
    console.log(`Internal staff / CRM-user contacts: ${internalRows.length}`);
    for (const r of internalRows) {
      console.log(`  - #${r.id} (${r.company_name || 'Unattached'}): ${r.email}`);
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
