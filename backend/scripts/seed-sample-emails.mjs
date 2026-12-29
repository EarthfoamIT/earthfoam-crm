import 'dotenv/config';
import mysql from 'mysql2/promise';

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '1234',
    database: process.env.DB_DATABASE || 'earthfoam_crm',
  });

  const [existing] = await conn.query(`SELECT COUNT(*) AS cnt FROM crm_emails`);
  if (existing[0].cnt > 0) {
    console.log(`crm_emails already has ${existing[0].cnt} rows — skipping sample email seed.`);
    await conn.end();
    return;
  }

  const [users] = await conn.query(`SELECT id, email, full_name FROM crm_users`);
  const userByEmail = new Map(users.map((u) => [u.email, u]));
  const ila = userByEmail.get('ila@earthfoam.com');
  const bhanu = userByEmail.get('bhanu@earthfoam.com');
  const pulsi = userByEmail.get('pulsi@earthfoam.com');

  const mailAccByUserId = new Map();
  for (const u of [ila, bhanu, pulsi].filter(Boolean)) {
    await conn.execute(
      `INSERT IGNORE INTO crm_mail_accounts (user_id, email, provider, is_active, last_synced_at)
       VALUES (?, ?, 'GMAIL', 1, NOW())`,
      [u.id, u.email],
    );
    const [acc] = await conn.query(`SELECT id FROM crm_mail_accounts WHERE user_id = ? LIMIT 1`, [u.id]);
    mailAccByUserId.set(u.id, Number(acc[0].id));
  }

  const [companies] = await conn.query(
    `SELECT id, name FROM crm_companies WHERE name IN ('Araam Sleep Products', 'Restwell mattress Co', 'PAF Group – Park Avenue Furniture')`,
  );
  const compMap = new Map(companies.map((c) => [c.name, Number(c.id)]));

  const sampleEmails = [
    {
      rfc: '<msg-araam-1@earthfoam.com>',
      thread: 'thr-araam-q1-pricing',
      company: 'Araam Sleep Products',
      accUser: ila,
      dir: 'OUTBOUND',
      from: 'ila@earthfoam.com',
      to: 'adrianaf@araaminc.com, feizal@araaminc.com',
      cc: 'pulsi@earthfoam.com',
      subject: 'Q1 2027 Organic Latex Core Pricing — 40ft HC Container',
      snippet: 'Hi Adriana, please find attached our Q1 2027 FOB pricing for 6" Organic Dunlop cores...',
      body: 'Hi Adriana & Feizal,\n\nPlease find attached our Q1 2027 FOB pricing for 6" Organic Dunlop cores (75kg/m3 and 85kg/m3).\nFor a full 40ft HC container, we can hold USD 245 / queen core through March.\n\nBest regards,\nIla Farshad',
      pinned: 1,
      hasAtt: 1,
      attName: 'Earthfoam_Q1_2027_Pricing_Araam.pdf',
      sentAt: '2026-12-18 09:15:00',
    },
    {
      rfc: '<msg-araam-2@araaminc.com>',
      thread: 'thr-araam-q1-pricing',
      company: 'Araam Sleep Products',
      accUser: ila,
      dir: 'INBOUND',
      from: 'divina.pascual@araaminc.com',
      to: 'ila@earthfoam.com',
      cc: 'pulsi@earthfoam.com, adrianaf@araaminc.com',
      subject: 'Re: Q1 2027 Organic Latex Core Pricing — 40ft HC Container',
      snippet: 'Thanks Ila. Can we lock USD 245 if we confirm two containers by Jan 10?',
      body: 'Hi Ila,\n\nThanks for the quote. Finance reviewed it — can we lock USD 245 per queen core if we confirm two 40ft HC containers by Jan 10?\n\nThanks,\nDivina Pascual\nController, Araam Sleep Products',
      pinned: 0,
      hasAtt: 0,
      sentAt: '2026-12-19 16:40:00',
    },
    {
      rfc: '<msg-araam-3@earthfoam.com>',
      thread: 'thr-araam-q1-pricing',
      company: 'Araam Sleep Products',
      accUser: pulsi,
      dir: 'OUTBOUND',
      from: 'pulsi@earthfoam.com',
      to: 'divina.pascual@araaminc.com, adrianaf@araaminc.com',
      cc: 'ila@earthfoam.com',
      subject: 'Re: Q1 2027 Organic Latex Core Pricing — 40ft HC Container',
      snippet: 'Confirmed — we will hold USD 245 for two 40ft HC containers booked before Jan 15.',
      body: 'Hi Divina,\n\nConfirmed from our side — we will hold USD 245 for two 40ft HC containers booked before Jan 15. Sending proforma schedule once you share preferred ETD.\n\nRegards,\nPulsi',
      pinned: 0,
      hasAtt: 0,
      sentAt: '2026-12-20 10:05:00',
    },
    {
      rfc: '<msg-araam-4@earthfoam.com>',
      thread: 'thr-araam-pillows',
      company: 'Araam Sleep Products',
      accUser: bhanu,
      dir: 'OUTBOUND',
      from: 'bhanu@earthfoam.com',
      to: 'haris.ayoubi@araaminc.com',
      cc: 'ila@earthfoam.com',
      subject: 'New Molded Contour Pillow Samples — Interzum Spec',
      snippet: 'Hi Haris, following up on the molded contour pillow spec sheet...',
      body: 'Hi Haris,\n\nSharing the updated spec sheet for our new molded contour pillow line. Let us know if you would like 4 sample pieces included in the next shipment.\n\nBest,\nBhanu Abeywardhana',
      pinned: 0,
      hasAtt: 1,
      attName: 'Earthfoam_Contour_Pillow_Spec.pdf',
      sentAt: '2026-12-24 11:20:00',
    },
    {
      rfc: '<msg-restwell-1@earthfoam.com>',
      thread: 'thr-restwell-toppers',
      company: 'Restwell mattress Co',
      accUser: bhanu,
      dir: 'OUTBOUND',
      from: 'bhanu@earthfoam.com',
      to: 'ashleya@restwell.com, hayleys@restwell.com',
      cc: 'pulsi@earthfoam.com',
      subject: 'Restwell 2" & 3" Natural Latex Toppers — January Allocation',
      snippet: 'Hi Ashley & Hayley, checking in on your January 2" and 3" topper forecast...',
      body: 'Hi Ashley & Hayley,\n\nChecking in on your January allocation for 2" and 3" natural latex toppers so we can reserve production capacity.\n\nBest regards,\nBhanu Abeywardhana',
      pinned: 1,
      hasAtt: 0,
      sentAt: '2026-12-22 14:10:00',
    },
    {
      rfc: '<msg-paf-1@earthfoam.com>',
      thread: 'thr-paf-intro',
      company: 'PAF Group – Park Avenue Furniture',
      accUser: ila,
      dir: 'OUTBOUND',
      from: 'ila@earthfoam.com',
      to: 'alykhans@pafgroup.com',
      cc: '',
      subject: 'Earthfoam GOLS Organic Latex Cores — Sample Offer for Calgary Plant',
      snippet: 'Hi Alykhan, great speaking with you regarding organic latex cores for King Koil Canada...',
      body: 'Hi Alykhan,\n\nGreat speaking with you regarding GOLS-certified organic latex cores for your Calgary production. We can dispatch 2" and 6" sample blocks next week.\n\nBest,\nIla Farshad',
      pinned: 1,
      hasAtt: 1,
      attName: 'Earthfoam_GOLS_Certificate_2026.pdf',
      sentAt: '2026-12-26 09:30:00',
    },
  ];

  for (const e of sampleEmails) {
    const companyId = compMap.get(e.company);
    if (!companyId || !e.accUser) continue;

    const [contacts] = await conn.query(
      `SELECT id FROM crm_contacts WHERE company_id = ? LIMIT 1`,
      [companyId],
    );
    const contactId = contacts?.[0]?.id || null;

    const [res] = await conn.execute(
      `INSERT IGNORE INTO crm_emails
        (rfc_message_id, thread_key, company_id, contact_id, mail_account_id, direction,
         from_email, to_emails, cc_emails, subject, snippet, body_text, is_pinned, has_attachments, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        e.rfc,
        e.thread,
        companyId,
        contactId,
        mailAccByUserId.get(e.accUser.id) || null,
        e.dir,
        e.from,
        e.to,
        e.cc,
        e.subject,
        e.snippet,
        e.body,
        e.pinned,
        e.hasAtt,
        e.sentAt,
      ],
    );

    if (e.hasAtt && res.insertId) {
      await conn.execute(
        `INSERT INTO crm_email_attachments (email_id, filename, mime_type, size_bytes, s3_key)
         VALUES (?, ?, 'application/pdf', 245760, ?)`,
        [res.insertId, e.attName, `sample-seed/${res.insertId}/${e.attName}`],
      );
    }
  }

  console.log('Seeded sample multi-rep email threads.');
  await conn.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
