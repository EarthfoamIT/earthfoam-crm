#!/usr/bin/env node
/**
 * Sanitized Division 7 (Retail) import from ERP DB (`hexsys.crm_companies` & `hexsys.crm_people`)
 * into Earthfoam CRM DB (`earthfoam_crm.crm_companies` & `earthfoam_crm.crm_contacts`).
 *
 * Usage:
 *   node backend/scripts/import-div7-erp-crm.mjs          # dry-run (read-only)
 *   node backend/scripts/import-div7-erp-crm.mjs --apply  # apply inside a transaction
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';

const APPLY = process.argv.includes('--apply');

const INTERNAL_DOMAINS = new Set(['earthfoam.com', 'earthfoam.lk', 'hexagonasia.com']);
const BLOCKED_DOMAINS = new Set([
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
  'proton.me',
  'protonmail.com',
  'sltnet.lk',
  ...INTERNAL_DOMAINS,
]);

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(k in process.env)) process.env[k] = v;
  }
}

function cleanCompanyName(raw) {
  let s = String(raw || '').replace(/,\s*$/, '').replace(/\s+/g, ' ').trim();
  const half = Math.floor(s.length / 2);
  if (s.length >= 8 && s.length % 2 === 0 && s.slice(0, half).toLowerCase() === s.slice(half).toLowerCase()) {
    s = s.slice(0, half).trim();
  }
  return s;
}

function normalizeCompanyName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/\b(private|pvt|limited|ltd|incorporated|inc|corporation|corp|company|co|llc|plc)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function cleanDomain(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split(':')[0];
  if (!s || s.includes('@') || /^\d+$/.test(s)) return null;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return null;
  if (BLOCKED_DOMAINS.has(s)) return null;
  return s;
}

function parsePersonContactFields(rawEmail, rawPhone, rawWa) {
  const phoneParts = [rawPhone, rawWa].map((x) => String(x || '').trim()).filter(Boolean);
  let phone = phoneParts[0] || null;
  let websiteFromEmail = null;
  const emails = [];

  const emailStr = String(rawEmail || '').trim();
  if (emailStr) {
    // Fix comma typo like nihalfhpl@live,com
    const fixed = emailStr.replace(/,([a-z]{2,})$/i, '.$1').replace(/@([^,\s]+),([a-z]{2,})/gi, '@$1.$2');
    const chunks = fixed.split(/[\/;,\s]+/).map((x) => x.trim()).filter(Boolean);
    for (const ch of chunks) {
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ch)) {
        const lower = ch.toLowerCase();
        const dom = lower.split('@')[1] || '';
        if (!INTERNAL_DOMAINS.has(dom)) emails.push(lower);
      } else if (/^\+?\d[\d\s-]{6,}$/.test(ch) && !phone) {
        phone = ch.replace(/\s+/g, '');
      } else if (/^(https?:\/\/|www\.)?[a-z0-9.-]+\.[a-z]{2,}$/i.test(ch) && !ch.includes('@')) {
        websiteFromEmail = ch.startsWith('http') ? ch : `https://${ch}`;
      }
    }
  }
  return { emails: Array.from(new Set(emails)), phone, websiteFromEmail };
}

async function main() {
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

  try {
    console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}`);

    const [erpComps] = await erpConn.query(
      `SELECT * FROM crm_companies WHERE erp_company_id = 7 AND deleted_at IS NULL ORDER BY id ASC`,
    );
    const [erpPpl] = await erpConn.query(
      `SELECT * FROM crm_people WHERE erp_company_id = 7 AND deleted_at IS NULL ORDER BY id ASC`,
    );

    // Count domain frequency across Div 7 ERP companies so shared hotel-chain domains are not claimed
    const domCounts = new Map();
    for (const c of erpComps) {
      const d = cleanDomain(c.email_domain);
      if (d) domCounts.set(d, (domCounts.get(d) || 0) + 1);
    }

    // Existing CRM state
    const [existingDiv7] = await crmConn.query(
      `SELECT id, normalized_name FROM crm_companies WHERE erp_company_id = 7 AND deleted_at IS NULL`,
    );
    const existingCompByNorm = new Map();
    for (const c of existingDiv7) {
      if (c.normalized_name && !existingCompByNorm.has(c.normalized_name)) {
        existingCompByNorm.set(c.normalized_name, Number(c.id));
      }
    }

    const [allDomRows] = await crmConn.query(
      `SELECT email_domains FROM crm_companies WHERE deleted_at IS NULL AND email_domains IS NOT NULL AND email_domains <> ''`,
    );
    const takenDomains = new Set();
    for (const r of allDomRows) {
      for (const d of String(r.email_domains).split(',')) {
        const clean = d.trim().toLowerCase();
        if (clean) takenDomains.add(clean);
      }
    }

    const [existingContactEmails] = await crmConn.query(
      `SELECT LOWER(TRIM(email)) AS email FROM crm_contacts WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> ''`,
    );
    const takenEmails = new Set(existingContactEmails.map((r) => String(r.email)));

    const [teamRows] = await crmConn.query(
      `SELECT id FROM crm_teams WHERE erp_company_id = 7 AND is_active = 1 ORDER BY id ASC LIMIT 1`,
    );
    const defaultTeamId = teamRows[0]?.id ? Number(teamRows[0].id) : null;

    // Pre-index ERP people by erp crm_company_id to enrich company website if needed
    const peopleByErpCompId = new Map();
    for (const p of erpPpl) {
      const cid = Number(p.crm_company_id);
      if (!peopleByErpCompId.has(cid)) peopleByErpCompId.set(cid, []);
      peopleByErpCompId.get(cid).push(p);
    }

    let companiesCreated = 0;
    let companiesMatchedExisting = 0;
    let contactsCreated = 0;
    let skippedDupEmail = 0;
    let skippedSharedDomain = 0;

    if (APPLY) await crmConn.beginTransaction();

    try {
      const erpIdToCrmId = new Map();

      for (const c of erpComps) {
        const name = cleanCompanyName(c.company_name);
        const norm = normalizeCompanyName(name);
        if (!name || !norm) continue;

        let crmCompId = existingCompByNorm.get(norm) || null;
        if (crmCompId) {
          companiesMatchedExisting++;
          erpIdToCrmId.set(Number(c.id), crmCompId);
          continue;
        }

        const rawDom = cleanDomain(c.email_domain);
        let safeDomain = null;
        if (rawDom) {
          if ((domCounts.get(rawDom) || 0) > 1 || takenDomains.has(rawDom)) {
            skippedSharedDomain++;
          } else {
            safeDomain = rawDom;
            takenDomains.add(rawDom);
          }
        }

        let website = c.website ? String(c.website).trim() : null;
        if (!website) {
          for (const p of peopleByErpCompId.get(Number(c.id)) || []) {
            const parsed = parsePersonContactFields(p.work_email, p.work_phone, p.whatsapp_number);
            if (parsed.websiteFromEmail) {
              website = parsed.websiteFromEmail;
              break;
            }
          }
        }

        const inferredKind = /^(mr|mrs|ms|miss|dr|rev|prof|eng)\.?\s+/i.test(name)
          ? 'INDIVIDUAL'
          : 'BUSINESS';
        const country = c.country ? String(c.country).trim() : 'Sri Lanka';
        const category = c.customer_category ? String(c.customer_category).trim().slice(0, 150) : null;
        const brand = c.brand_name ? String(c.brand_name).trim().slice(0, 150) : null;
        const notes = c.notes ? String(c.notes).trim() : null;

        if (APPLY) {
          const [ins] = await crmConn.execute(
            `INSERT INTO crm_companies
              (erp_company_id, name, normalized_name, customer_type, account_kind, customer_category, brand_name,
               address, country, region, website, email_domains, team_id, visibility, lead_source, notes)
             VALUES (7, ?, ?, 'POTENTIAL', ?, ?, ?, ?, ?, 'Asia', ?, ?, ?, 'TEAM', ?, ?)`,
            [
              name.slice(0, 255),
              norm.slice(0, 255),
              inferredKind,
              category,
              brand,
              c.address ? String(c.address).trim() : null,
              country.slice(0, 100),
              website ? website.slice(0, 255) : null,
              safeDomain,
              defaultTeamId,
              c.lead_source ? String(c.lead_source).trim().slice(0, 100) : 'ERP CRM',
              notes,
            ],
          );
          crmCompId = Number(ins.insertId);
          if (defaultTeamId) {
            await crmConn.execute(
              `INSERT IGNORE INTO crm_company_access (company_id, team_id) VALUES (?, ?)`,
              [crmCompId, defaultTeamId],
            );
          }
        } else {
          crmCompId = -Number(c.id);
        }

        existingCompByNorm.set(norm, crmCompId);
        erpIdToCrmId.set(Number(c.id), crmCompId);
        companiesCreated++;
      }

      for (const p of erpPpl) {
        const crmCompId = erpIdToCrmId.get(Number(p.crm_company_id));
        if (!crmCompId) continue;

        const fullName = [p.first_name, p.last_name]
          .map((x) => (x ? String(x).trim() : ''))
          .filter(Boolean)
          .join(' ')
          .slice(0, 200);
        if (!fullName) continue;

        const parsed = parsePersonContactFields(p.work_email, p.work_phone, p.whatsapp_number);
        const title = p.job_title ? String(p.job_title).trim().slice(0, 150) : null;
        const country = p.country ? String(p.country).trim().slice(0, 100) : 'Sri Lanka';

        if (parsed.emails.length > 0) {
          for (let i = 0; i < parsed.emails.length; i++) {
            const em = parsed.emails[i];
            if (takenEmails.has(em)) {
              skippedDupEmail++;
              continue;
            }
            takenEmails.add(em);
            if (APPLY) {
              await crmConn.execute(
                `INSERT INTO crm_contacts
                  (company_id, erp_company_id, full_name, title, role_tag, email, phone, country, region, team_id, visibility)
                 VALUES (?, 7, ?, ?, ?, ?, ?, ?, 'Asia', ?, 'TEAM')`,
                [
                  crmCompId,
                  fullName,
                  title,
                  i === 0 ? 'PRIMARY' : 'OTHER',
                  em,
                  parsed.phone ? parsed.phone.slice(0, 60) : null,
                  country,
                  defaultTeamId,
                ],
              );
            }
            contactsCreated++;
          }
        } else if (parsed.phone) {
          if (APPLY) {
            const [dupPh] = await crmConn.query(
              `SELECT id FROM crm_contacts WHERE company_id = ? AND deleted_at IS NULL AND phone = ? LIMIT 1`,
              [crmCompId, parsed.phone.slice(0, 60)],
            );
            if (!dupPh.length) {
              await crmConn.execute(
                `INSERT INTO crm_contacts
                  (company_id, erp_company_id, full_name, title, role_tag, email, phone, country, region, team_id, visibility)
                 VALUES (?, 7, ?, ?, 'PRIMARY', NULL, ?, ?, 'Asia', ?, 'TEAM')`,
                [crmCompId, fullName, title, parsed.phone.slice(0, 60), country, defaultTeamId],
              );
              contactsCreated++;
            }
          } else {
            contactsCreated++;
          }
        }
      }

      if (APPLY) await crmConn.commit();
      console.log('Div 7 import summary:', {
        mode: APPLY ? 'APPLY' : 'DRY-RUN',
        companiesCreated,
        companiesMatchedExisting,
        contactsCreated,
        skippedDupEmail,
        skippedSharedDomain,
      });
    } catch (err) {
      if (APPLY) await crmConn.rollback();
      throw err;
    }
  } finally {
    await erpConn.end();
    await crmConn.end();
  }
}

main().catch((err) => {
  console.error('Import failed:', err);
  process.exit(1);
});
