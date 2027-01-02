import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mysql from 'mysql2/promise';

const INTERNAL_DOMAINS = new Set(['earthfoam.com', 'earthfoam.lk', 'hexagonasia.com']);
const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'hotmail.com',
  'hotmail.co.uk',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
  'zoho.com',
  'yandex.com',
  'mail.com',
]);

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripHtmlToText(html) {
  if (!html) return '';
  const stripped = String(html)
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<td[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(stripped);
}

function cleanEmailBody(bodyText, bodyHtml, subjectFallback) {
  let raw = bodyText && String(bodyText).trim() ? String(bodyText) : stripHtmlToText(bodyHtml);
  raw = decodeHtmlEntities(raw)
    .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!raw && subjectFallback) {
    raw = String(subjectFallback).trim();
  }
  return raw.slice(0, 25000);
}

function extractCleanSnippet(bodyText, fallback) {
  const raw = String(bodyText || fallback || '').replace(/\r\n/g, '\n');
  const markers = [
    /\n\s*On\s+[^\n]{8,160}?\bwrote:\s*\n/i,
    /\n\s*On\s+[^\n]{8,120}\n[^\n]{0,120}?\bwrote:\s*\n/i,
    /\n\s*-{3,}\s*Original Message\s*-{3,}\s*\n/i,
    /\n\s*-{5,}\s*Forwarded message\s*-{5,}\s*\n/i,
    /\n\s*_{10,}\s*\n\s*From:\s*[^\n]+/i,
    /\n\s*From:\s*[^\n]+\n\s*(?:Sent|Date):\s*[^\n]+/i,
    /\n\s*>\s*[^\n]*(?:\n\s*>[^\n]*)*/,
  ];
  let cut = -1;
  for (const re of markers) {
    const m = re.exec(raw);
    if (m && m.index > 0 && (cut === -1 || m.index < cut)) cut = m.index;
  }
  const clean = (cut > 0 ? raw.slice(0, cut) : raw).replace(/\s+/g, ' ').trim();
  return (clean || String(fallback || '')).slice(0, 480);
}

function extractEmails(raw) {
  if (!raw) return [];
  const matches = String(raw).match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || [];
  return Array.from(new Set(matches.map((m) => m.toLowerCase())));
}

function normalizeSubject(subject) {
  return String(subject || '')
    .replace(/^(?:\s*(?:re|fwd?|aw|sv|vs)\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSinceArg() {
  const eq = process.argv.find((a) => a.startsWith('--since='));
  if (eq) return eq.slice('--since='.length).trim();
  const idx = process.argv.indexOf('--since');
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1].trim();
  return null;
}

function resolveThreadKey(existingMap, companyId, subject, rfcKey) {
  const norm = normalizeSubject(subject).toLowerCase();
  if (norm && norm !== '(no subject)') {
    const mapKey = `${companyId}:${norm}`;
    const existing = existingMap.get(mapKey);
    if (existing) return existing;
    const fresh = String(rfcKey).slice(0, 190);
    existingMap.set(mapKey, fresh);
    return fresh;
  }
  return String(rfcKey).slice(0, 190);
}

async function main() {
  const sinceDate = parseSinceArg();
  loadEnvFile(path.resolve(process.cwd(), '.env'));

  const erpConn = await mysql.createConnection({
    host: process.env.ERP_DB_HOST,
    port: Number(process.env.ERP_DB_PORT || 3306),
    user: process.env.ERP_DB_USERNAME,
    password: process.env.ERP_DB_PASSWORD,
    database: process.env.ERP_DB_DATABASE || 'hexsys',
    charset: 'utf8mb4',
  });

  const crmConn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE || 'earthfoam_crm',
    charset: 'utf8mb4',
  });

  console.log('Connected to ERP DB and CRM DB.');

  // 1. Ensure every CRM user with an erp_user_id has a crm_mail_accounts row
  const [crmUsers] = await crmConn.query(
    `SELECT id, email, erp_user_id FROM crm_users WHERE erp_user_id IS NOT NULL`,
  );
  const erpUserToMailAccId = new Map();

  for (const u of crmUsers) {
    const email = String(u.email).trim().toLowerCase();
    await crmConn.execute(
      `INSERT IGNORE INTO crm_mail_accounts (user_id, email, provider, is_active)
       VALUES (?, ?, 'GMAIL', 1)`,
      [u.id, email],
    );
    const [accRows] = await crmConn.query(
      `SELECT id FROM crm_mail_accounts WHERE user_id = ? ORDER BY id ASC LIMIT 1`,
      [u.id],
    );
    if (accRows[0]?.id) {
      erpUserToMailAccId.set(Number(u.erp_user_id), Number(accRows[0].id));
    }
  }
  console.log(`Mapped ${erpUserToMailAccId.size} ERP user(s) to CRM mail accounts.`);

  // 2. Build company/contact matching indexes from CRM DB
  const [privateRows] = await crmConn.query(
    `SELECT DISTINCT company_id, thread_key FROM crm_emails WHERE is_private = 1 AND company_id IS NOT NULL`,
  );
  const privateThreads = new Set(
    privateRows.map((r) => `${r.company_id}|${r.thread_key}`),
  );

  const [companies] = await crmConn.query(
    `SELECT id, erp_customer_id, email_domains FROM crm_companies WHERE deleted_at IS NULL`,
  );
  const byErpCustId = new Map();
  const byDomain = new Map();

  for (const c of companies) {
    if (c.erp_customer_id !== null && c.erp_customer_id !== undefined) {
      byErpCustId.set(Number(c.erp_customer_id), Number(c.id));
    }
    if (c.email_domains) {
      for (const dom of String(c.email_domains).split(',')) {
        const clean = dom.trim().toLowerCase();
        if (clean && !INTERNAL_DOMAINS.has(clean) && !PUBLIC_EMAIL_DOMAINS.has(clean)) {
          byDomain.set(clean, Number(c.id));
        }
      }
    }
  }

  const [contacts] = await crmConn.query(
    `SELECT id, company_id, LOWER(TRIM(email)) AS email FROM crm_contacts WHERE deleted_at IS NULL AND email IS NOT NULL`,
  );
  const byEmail = new Map();
  for (const ct of contacts) {
    if (!ct.email) continue;
    const dom = ct.email.split('@')[1] || '';
    if (INTERNAL_DOMAINS.has(dom)) continue;
    const cid = ct.company_id ? Number(ct.company_id) : null;
    byEmail.set(ct.email, { companyId: cid, contactId: Number(ct.id) });
    if (cid) {
      if (dom && !PUBLIC_EMAIL_DOMAINS.has(dom) && !byDomain.has(dom)) {
        byDomain.set(dom, cid);
      }
    }
  }
  console.log(
    `Matching index: ${byEmail.size} contacts, ${byDomain.size} corporate domains.`,
  );

  // 3. Load already-present rfc_message_ids & existing thread keys for continuity
  const [existingRows] = await crmConn.query(
    `SELECT rfc_message_id, company_id, subject, thread_key FROM crm_emails ORDER BY sent_at DESC`,
  );
  const seenRfc = new Set();
  const existingThreadByCompSubj = new Map();
  for (const r of existingRows) {
    seenRfc.add(String(r.rfc_message_id));
    if (r.company_id && r.thread_key) {
      const norm = normalizeSubject(r.subject).toLowerCase();
      if (norm && norm !== '(no subject)') {
        const mk = `${r.company_id}:${norm}`;
        if (!existingThreadByCompSubj.has(mk)) {
          existingThreadByCompSubj.set(mk, String(r.thread_key));
        }
      }
    }
  }
  const seenGmailId = new Set();

  let lastId = 0;
  let scanned = 0;
  let skippedDup = 0;
  let skippedInternal = 0;
  let skippedUnmatched = 0;
  let insertedEmails = 0;
  let insertedAttachments = 0;
  const batchSize = 2000;

  while (true) {
    const whereSql = sinceDate ? `WHERE id > ? AND email_date >= ?` : `WHERE id > ?`;
    const queryParams = sinceDate ? [lastId, sinceDate, batchSize] : [lastId, batchSize];
    const [rows] = await erpConn.query(
      `SELECT id, erp_user_id, customer_id, customer_email, gmail_message_id, gmail_thread_id,
              rfc_message_id, direction, from_email, to_emails, cc_emails, subject, snippet,
              body_text, body_html, email_date, has_attachments
       FROM crm_email_messages
       ${whereSql}
       ORDER BY id ASC
       LIMIT ?`,
      queryParams,
    );

    if (!rows.length) break;
    lastId = Number(rows[rows.length - 1].id);
    scanned += rows.length;

    const insertedBatch = []; // { oldMsgId, newEmailId }

    for (const m of rows) {
      const gmailId = String(m.gmail_message_id || '').trim();
      const rawRfc = String(m.rfc_message_id || '').trim();
      const rfcKey = (rawRfc || (gmailId ? `gmail-${gmailId}` : `erp-${m.id}`)).slice(0, 480);

      if (seenRfc.has(rfcKey) || (gmailId && seenGmailId.has(gmailId))) {
        skippedDup++;
        continue;
      }

      // Match to CRM company & contact
      const fromAddrs = extractEmails(m.from_email);
      const toAddrs = extractEmails(m.to_emails);
      const ccAddrs = extractEmails(m.cc_emails);
      const custAddrs = extractEmails(m.customer_email);
      const allExternal = [...custAddrs, ...fromAddrs, ...toAddrs, ...ccAddrs].filter((addr) => {
        const dom = addr.split('@')[1] || '';
        return dom && !INTERNAL_DOMAINS.has(dom);
      });

      if (allExternal.length === 0) {
        skippedInternal++;
        continue;
      }

      let companyId = null;
      let contactId = null;

      for (const addr of allExternal) {
        if (byEmail.has(addr)) {
          const hit = byEmail.get(addr);
          if (hit.companyId) {
            companyId = hit.companyId;
            contactId = hit.contactId;
            break;
          }
        }
      }

      if (!companyId) {
        for (const addr of allExternal) {
          const dom = addr.split('@')[1] || '';
          if (dom && byDomain.has(dom)) {
            companyId = byDomain.get(dom);
            break;
          }
        }
      }

      if (!companyId) {
        skippedUnmatched++;
        continue;
      }

      seenRfc.add(rfcKey);
      if (gmailId) seenGmailId.add(gmailId);

      const subject = String(m.subject || '(no subject)').slice(0, 480);
      const bodyText = cleanEmailBody(m.body_text, m.body_html, subject);
      const snippet = extractCleanSnippet(bodyText, m.snippet || subject);
      const threadKey = resolveThreadKey(existingThreadByCompSubj, companyId, subject, rfcKey);
      const mailAccountId = erpUserToMailAccId.get(Number(m.erp_user_id)) || null;
      const fromEmail = (fromAddrs[0] || String(m.from_email || '') || 'unknown@earthfoam.com').slice(0, 255);
      const toEmails = toAddrs.join(', ') || (m.to_emails ? String(m.to_emails).slice(0, 2000) : null);
      const ccEmails = ccAddrs.join(', ') || null;
      const sentAt = m.email_date ? new Date(m.email_date) : new Date();
      const hasAtt = String(m.has_attachments || '').toUpperCase() === 'Y' ? 1 : 0;
      const isPrivate = privateThreads.has(`${companyId}|${threadKey}`) ? 1 : 0;

      const [res] = await crmConn.execute(
        `INSERT IGNORE INTO crm_emails
          (rfc_message_id, thread_key, company_id, contact_id, mail_account_id, direction,
           from_email, to_emails, cc_emails, subject, snippet, body_text, has_attachments, is_private, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rfcKey,
          threadKey,
          companyId,
          contactId,
          mailAccountId,
          m.direction === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND',
          fromEmail,
          toEmails,
          ccEmails,
          subject,
          snippet,
          bodyText || null,
          hasAtt,
          isPrivate,
          Number.isNaN(sentAt.getTime()) ? new Date() : sentAt,
        ],
      );

      if (res.affectedRows > 0) {
        insertedEmails++;
        if (hasAtt) {
          insertedBatch.push({ oldMsgId: Number(m.id), newEmailId: Number(res.insertId) });
        }
      }
    }

    // Copy deduplicated S3 attachments for newly inserted emails in this batch
    if (insertedBatch.length > 0) {
      const oldToNew = new Map(insertedBatch.map((x) => [x.oldMsgId, x.newEmailId]));
      const oldIds = insertedBatch.map((x) => x.oldMsgId);
      const [attRows] = await erpConn.query(
        `SELECT message_id, filename, mime_type, size_bytes, s3_key
         FROM crm_email_attachments
         WHERE message_id IN (${oldIds.map(() => '?').join(',')})`,
        oldIds,
      );

      const seenAttPerEmail = new Set();
      const attValues = [];
      for (const att of attRows) {
        const newEmailId = oldToNew.get(Number(att.message_id));
        if (!newEmailId || !att.s3_key) continue;
        const fname = String(att.filename || 'attachment').slice(0, 480);
        const dedupKey = `${newEmailId}:${fname.toLowerCase()}:${Number(att.size_bytes || 0)}`;
        if (seenAttPerEmail.has(dedupKey)) continue;
        seenAttPerEmail.add(dedupKey);
        attValues.push([
          newEmailId,
          fname,
          att.mime_type ? String(att.mime_type).slice(0, 240) : null,
          att.size_bytes ? Number(att.size_bytes) : null,
          String(att.s3_key).slice(0, 990),
        ]);
      }

      if (attValues.length > 0) {
        await crmConn.query(
          `INSERT INTO crm_email_attachments (email_id, filename, mime_type, size_bytes, s3_key)
           VALUES ?`,
          [attValues],
        );
        insertedAttachments += attValues.length;
      }
    }

    if (scanned % 20000 === 0 || rows.length < batchSize) {
      console.log(
        `Progress: scanned=${scanned}, insertedEmails=${insertedEmails}, insertedAttachments=${insertedAttachments}, skippedDup=${skippedDup}, skippedInternal=${skippedInternal}, skippedUnmatched=${skippedUnmatched}`,
      );
    }
  }

  console.log('Migration complete!', {
    sinceDate: sinceDate || 'ALL',
    scanned,
    insertedEmails,
    insertedAttachments,
    skippedDup,
    skippedInternal,
    skippedUnmatched,
  });

  await erpConn.end();
  await crmConn.end();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
