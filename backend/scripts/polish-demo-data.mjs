import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

async function main() {
  const crm = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '1234',
    database: process.env.DB_DATABASE || 'earthfoam_crm',
  });

  const [admins] = await crm.query(`SELECT id FROM crm_users WHERE role = 'SUPER_ADMIN' LIMIT 1`);
  const adminId = Number(admins?.[0]?.id || 1);

  // 1. Demo Sales Rep (Canada Team + Managed Country: Canada)
  const demoPassHash = await bcrypt.hash('Demo@1234', 10);
  await crm.execute(
    `INSERT INTO crm_users
      (email, full_name, role, erp_company_id, auth_provider, password_hash, managed_countries, is_active)
     VALUES ('demo.rep@earthfoam.com', 'Demo Canada Rep', 'REP', 3, 'BOTH', ?, 'Canada', 1)
     ON DUPLICATE KEY UPDATE
       password_hash = VALUES(password_hash),
       managed_countries = VALUES(managed_countries),
       is_active = 1`,
    [demoPassHash],
  );
  const [[demoRep]] = await crm.query(`SELECT id FROM crm_users WHERE email = 'demo.rep@earthfoam.com' LIMIT 1`);
  const [[canadaTeam]] = await crm.query(`SELECT id FROM crm_teams WHERE name = 'Canada Team' LIMIT 1`);
  if (canadaTeam?.id && demoRep?.id) {
    await crm.execute(
      `INSERT IGNORE INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, 'MEMBER')`,
      [canadaTeam.id, demoRep.id],
    );
  }

  // 2. Spread 8 open Canada opportunities across stages with realistic notes
  const [stages] = await crm.query(
    `SELECT id, stage_name, default_win_pct FROM crm_pipeline_stages
     WHERE erp_company_id = 3 AND is_won = 0 AND is_lost = 0 ORDER BY sort_order ASC`,
  );
  const [opps] = await crm.query(
    `SELECT id, company_id, title FROM crm_opportunities
     WHERE erp_company_id = 3 AND status = 'OPEN' AND deleted_at IS NULL
     ORDER BY id ASC LIMIT 8`,
  );

  const stageNotes = [
    { stageIdx: 1, note: 'Qualified 40ft HC organic Dunlop latex core requirement (65 & 75 kg/m3).' },
    { stageIdx: 1, note: 'Confirmed annual volume ~12 containers; awaiting sample dimensions.' },
    { stageIdx: 2, note: '75kg/m3 Queen & King latex samples dispatched via DHL — awaiting QC test.' },
    { stageIdx: 2, note: 'Sample core delivered to Toronto plant; testing firmness & ILD this week.' },
    { stageIdx: 3, note: 'Quoted CIF Vancouver USD 248/core, valid 30 days.' },
    { stageIdx: 3, note: 'Sent revised container pricing with 7-zone pin-core option.' },
    { stageIdx: 4, note: 'Negotiating 30-day credit terms & Q1 trial container schedule.' },
    { stageIdx: 4, note: 'Finalizing packaging specs and GOLS certificate copy before PO.' },
  ];

  for (let i = 0; i < Math.min(opps.length, stageNotes.length); i++) {
    const opp = opps[i];
    const cfg = stageNotes[i];
    const st = stages[Math.min(cfg.stageIdx, stages.length - 1)];
    if (!st) continue;
    await crm.execute(
      `UPDATE crm_opportunities SET stage_id = ?, win_probability = ? WHERE id = ?`,
      [st.id, st.default_win_pct ?? 40, opp.id],
    );
    const [existingNote] = await crm.query(
      `SELECT id FROM crm_activities WHERE opportunity_id = ? AND body = ? LIMIT 1`,
      [opp.id, cfg.note],
    );
    if (!existingNote?.length) {
      await crm.execute(
        `INSERT INTO crm_activities (company_id, opportunity_id, activity_type, subject, body, created_by)
         VALUES (?, ?, 'STAGE_CHANGE', ?, ?, ?)`,
        [opp.company_id, opp.id, `Stage moved to ${st.stage_name}`, cfg.note, adminId],
      );
    }
  }

  // 3. Seed 4 realistic follow-ups (overdue, today, upcoming)
  const followUps = [
    { idx: 2, subject: 'Follow up on 75kg/m3 sample QC feedback', offsetDays: -3, body: 'Call purchasing manager to confirm compression test results.' },
    { idx: 4, subject: 'Confirm CIF Vancouver quotation approval', offsetDays: 0, body: 'Check if management signed off on USD 248/core quote.' },
    { idx: 6, subject: 'Send GOLS & OEKO-TEX certificates for PO', offsetDays: 2, body: 'Attach updated 2026 GOLS certificate.' },
    { idx: 0, subject: 'Schedule discovery call for Q2 container plan', offsetDays: 5, body: 'Review annual forecast and lead times.' },
  ];
  for (const fu of followUps) {
    const opp = opps[fu.idx];
    if (!opp) continue;
    const [dup] = await crm.query(
      `SELECT id FROM crm_activities WHERE opportunity_id = ? AND activity_type = 'TASK' AND subject = ? LIMIT 1`,
      [opp.id, fu.subject],
    );
    if (!dup?.length) {
      await crm.execute(
        `INSERT INTO crm_activities
          (company_id, opportunity_id, activity_type, subject, body, due_at, assigned_to, created_by)
         VALUES (?, ?, 'TASK', ?, ?, DATE_ADD(CURDATE(), INTERVAL ? DAY), ?, ?)`,
        [opp.company_id, opp.id, fu.subject, fu.body, fu.offsetDays, adminId, adminId],
      );
    }
  }

  // 4. Import domain-matched real customer emails & S3 attachments from hexsys (if local hexsys is present)
  let importedEmails = 0;
  let importedAtts = 0;
  try {
    const hexsys = await mysql.createConnection({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USERNAME || 'root',
      password: process.env.DB_PASSWORD || '1234',
      database: 'hexsys',
    });

    const [compRows] = await crm.query(
      `SELECT id, erp_customer_id, email_domains FROM crm_companies
       WHERE deleted_at IS NULL AND email_domains IS NOT NULL AND TRIM(email_domains) <> ''`,
    );
    const domainToComp = new Map();
    for (const c of compRows) {
      for (const d of String(c.email_domains).split(',')) {
        const dom = d.trim().toLowerCase();
        if (dom && !['earthfoam.com', 'earthfoam.lk', 'gmail.com'].includes(dom)) {
          domainToComp.set(dom, Number(c.id));
        }
      }
    }

    const [msgs] = await hexsys.query(
      `SELECT id, gmail_thread_id, rfc_message_id, direction, from_email, to_emails, cc_emails,
              subject, snippet, body_text, email_date, has_attachments
       FROM crm_email_messages
       WHERE subject IS NOT NULL AND TRIM(subject) <> ''
       ORDER BY email_date DESC
       LIMIT 1500`,
    );

    const [mailAccs] = await crm.query(`SELECT id FROM crm_mail_accounts ORDER BY id ASC LIMIT 1`);
    const mailAccountId = mailAccs?.[0]?.id ? Number(mailAccs[0].id) : null;

    for (const m of msgs) {
      if (importedEmails >= 25) break;
      const allEmails = `${m.from_email || ''} ${m.to_emails || ''}`.toLowerCase();
      const matchedAddresses = allEmails.match(/[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})/g) || [];
      let matchedCompanyId = null;
      for (const addr of matchedAddresses) {
        const dom = addr.split('@')[1];
        if (domainToComp.has(dom)) {
          matchedCompanyId = domainToComp.get(dom);
          break;
        }
      }
      if (!matchedCompanyId) continue;

      const rfcId = m.rfc_message_id || `hexsys-msg-${m.id}`;
      const [ins] = await crm.execute(
        `INSERT IGNORE INTO crm_emails
          (rfc_message_id, thread_key, company_id, mail_account_id, direction, from_email, to_emails, cc_emails,
           subject, snippet, body_text, has_attachments, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(rfcId).slice(0, 480),
          String(m.gmail_thread_id || rfcId).slice(0, 250),
          matchedCompanyId,
          mailAccountId,
          m.direction === 'INBOUND' ? 'INBOUND' : 'OUTBOUND',
          String(m.from_email || 'sales@earthfoam.com').slice(0, 255),
          m.to_emails || null,
          m.cc_emails || null,
          String(m.subject).slice(0, 480),
          String(m.snippet || '').slice(0, 480),
          m.body_text || m.snippet || null,
          m.has_attachments === 'Y' ? 1 : 0,
          m.email_date || new Date(),
        ],
      );
      if (ins.affectedRows > 0) {
        importedEmails++;
        const newEmailId = Number(ins.insertId);
        const [atts] = await hexsys.query(
          `SELECT filename, mime_type, size_bytes, s3_key FROM crm_email_attachments WHERE message_id = ? LIMIT 5`,
          [m.id],
        );
        for (const a of atts) {
          await crm.execute(
            `INSERT INTO crm_email_attachments (email_id, filename, mime_type, size_bytes, s3_key)
             VALUES (?, ?, ?, ?, ?)`,
            [newEmailId, a.filename, a.mime_type, a.size_bytes || 0, a.s3_key],
          );
          importedAtts++;
        }
      }
    }
    await hexsys.end();
  } catch (err) {
    console.log('Hexsys email import skipped:', err?.message || err);
  }

  console.log(
    JSON.stringify({
      ok: true,
      demoRep: 'demo.rep@earthfoam.com',
      opportunitiesPolished: Math.min(opps.length, stageNotes.length),
      importedEmails,
      importedAtts,
    }),
  );

  await crm.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
