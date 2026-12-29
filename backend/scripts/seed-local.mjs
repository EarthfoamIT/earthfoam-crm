import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';

const BLOCKED_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'hotmail.com',
  'hotmail.co.uk',
  'outlook.com',
  'live.com',
  'earthfoam.com',
  'earthfoam.lk',
]);

function normalizeName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/\b(private|pvt|limited|ltd|incorporated|inc|corporation|corp|company|co|llc|plc)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function cellText(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (val.text) return String(val.text).trim();
    if (val.hyperlink) return String(val.text || val.hyperlink).replace(/^mailto:/i, '').trim();
    if (Array.isArray(val.richText)) return val.richText.map((r) => r.text).join('').trim();
  }
  return String(val).replace(/^'+/, '').trim();
}

function extractDomain(emailOrUrl) {
  const s = String(emailOrUrl || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('@')) {
    const dom = s.split('@').pop().trim();
    return BLOCKED_DOMAINS.has(dom) ? '' : dom;
  }
  const clean = s
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split(':')[0]
    .trim();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean) || BLOCKED_DOMAINS.has(clean)) return '';
  return clean;
}

function mapCustomerType(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('current')) return 'CURRENT';
  if (s.includes('sample')) return 'SAMPLE';
  if (s.includes('inactive')) return 'INACTIVE';
  if (s.includes('no longer')) return 'CLOSED';
  return 'POTENTIAL';
}

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '1234',
    database: process.env.DB_DATABASE || 'earthfoam_crm',
  });

  console.log('1. Seeding crm_countries from hexsys.continent...');
  const [continentRows] = await conn.query(
    `SELECT country, region, subregion, alpha3 FROM hexsys.continent WHERE country IS NOT NULL`,
  );
  for (const r of continentRows) {
    await conn.execute(
      `INSERT INTO crm_countries (country, region, subregion, alpha3)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE region = VALUES(region), subregion = VALUES(subregion), alpha3 = VALUES(alpha3)`,
      [r.country, r.region, r.subregion, r.alpha3],
    );
  }
  console.log(`   Seeded ${continentRows.length} countries.`);

  console.log('2. Seeding pipeline stages...');
  const exportStages = [
    ['Potential', 1, 15, 0, 0],
    ['Sample Requested', 2, 30, 0, 0],
    ['Sample Sent', 3, 45, 0, 0],
    ['Quotation', 4, 65, 0, 0],
    ['Negotiation', 5, 80, 0, 0],
    ['Won', 6, 100, 1, 0],
    ['Lost', 7, 0, 0, 1],
  ];
  const localStages = [
    ['Inquiry', 1, 20, 0, 0],
    ['Demo / Sample', 2, 40, 0, 0],
    ['Quotation', 3, 65, 0, 0],
    ['Negotiation', 4, 80, 0, 0],
    ['Won', 5, 100, 1, 0],
    ['Lost', 6, 0, 0, 1],
  ];
  const [existingStages] = await conn.query(`SELECT COUNT(*) AS cnt FROM crm_pipeline_stages`);
  if (existingStages[0].cnt === 0) {
    for (const [name, order, pct, won, lost] of exportStages) {
      await conn.execute(
        `INSERT INTO crm_pipeline_stages (erp_company_id, stage_name, sort_order, default_win_pct, is_won, is_lost)
         VALUES (3, ?, ?, ?, ?, ?)`,
        [name, order, pct, won, lost],
      );
    }
    for (const [name, order, pct, won, lost] of localStages) {
      await conn.execute(
        `INSERT INTO crm_pipeline_stages (erp_company_id, stage_name, sort_order, default_win_pct, is_won, is_lost)
         VALUES (7, ?, ?, ?, ?, ?)`,
        [name, order, pct, won, lost],
      );
    }
  }

  console.log('3. Seeding teams & users...');
  const teamsSeed = [
    ['Canada Team', 3, 'Northern America'],
    ['US Team', 3, 'Northern America'],
    ['Australia Team', 3, 'Oceania'],
    ['Europe Team', 3, 'Europe'],
    ['Asia-Pacific Team', 3, 'Asia'],
    ['Local Team', 7, 'Asia'],
  ];
  const teamMap = new Map();
  for (const [name, div, region] of teamsSeed) {
    await conn.execute(
      `INSERT IGNORE INTO crm_teams (name, erp_company_id, region) VALUES (?, ?, ?)`,
      [name, div, region],
    );
    const [rows] = await conn.query(`SELECT id FROM crm_teams WHERE name = ? LIMIT 1`, [name]);
    teamMap.set(name, Number(rows[0].id));
  }

  const adminPassHash = await bcrypt.hash('Admin@1234', 10);
  const repPassHash = await bcrypt.hash('Earthfoam@123', 10);

  await conn.execute(
    `INSERT INTO crm_users (email, full_name, role, erp_company_id, auth_provider, password_hash, signature_html)
     VALUES ('admin@earthfoam.com', 'Earthfoam Super Admin', 'SUPER_ADMIN', NULL, 'BOTH', ?, '<p>Best regards,<br/><strong>Earthfoam Super Admin</strong></p>')
     ON DUPLICATE KEY UPDATE role = 'SUPER_ADMIN', erp_company_id = NULL, auth_provider = 'BOTH', password_hash = VALUES(password_hash)`,
    [adminPassHash],
  );
  const [adminRow] = await conn.query(`SELECT id FROM crm_users WHERE email = 'admin@earthfoam.com'`);
  const adminId = Number(adminRow[0].id);

  const reps = [
    ['ila@earthfoam.com', 'Ila Farshad', 'REP', 3, 'Canada Team'],
    ['bhanu@earthfoam.com', 'Bhanu Abeywardhana', 'REP', 3, 'Canada Team'],
    ['januka@earthfoam.com', 'Januka Karunasena', 'REP', 3, 'Canada Team'],
    ['hirantha@earthfoam.com', 'Hirantha Mahathanthila', 'REP', 3, 'Canada Team'],
    ['pulsi@earthfoam.com', 'Pulsi', 'REP', 3, 'Canada Team'],
    ['local@earthfoam.lk', 'Local Sales Rep', 'REP', 7, 'Local Team'],
  ];
  const userByName = new Map();
  for (const [email, fullName, role, div, teamName] of reps) {
    await conn.execute(
      `INSERT IGNORE INTO crm_users (email, full_name, role, erp_company_id, auth_provider, password_hash)
       VALUES (?, ?, ?, ?, 'BOTH', ?)`,
      [email, fullName, role, div, repPassHash],
    );
    const [uRow] = await conn.query(`SELECT id FROM crm_users WHERE email = ?`, [email]);
    const uid = Number(uRow[0].id);
    userByName.set(fullName.toLowerCase(), uid);
    await conn.execute(
      `INSERT IGNORE INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, 'MEMBER')`,
      [teamMap.get(teamName), uid],
    );
  }

  console.log('4. Importing Canada - CRM.xlsx...');
  const [existingComps] = await conn.query(`SELECT COUNT(*) AS cnt FROM crm_companies`);
  if (existingComps[0].cnt > 0) {
    console.log(`   crm_companies already has ${existingComps[0].cnt} rows — skipping Excel import.`);
    await conn.end();
    return;
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile('/home/ubuntu/Downloads/Canada - CRM.xlsx');
  const sheet = wb.getWorksheet('Sheet1');

  const [geoRows] = await conn.query(`SELECT country, region, subregion FROM crm_countries WHERE country = 'Canada' LIMIT 1`);
  const canadaRegion = geoRows?.[0]?.region || 'Northern America';
  const canadaSubregion = geoRows?.[0]?.subregion || 'Northern America';
  const canadaTeamId = teamMap.get('Canada Team');

  const [stageRows] = await conn.query(
    `SELECT id, stage_name, default_win_pct FROM crm_pipeline_stages WHERE erp_company_id = 3 ORDER BY sort_order ASC`,
  );
  const potentialStage = stageRows[0];
  const sampleStage = stageRows[2] || stageRows[1];

  // Contact Person 1..7 column offsets (1-indexed Excel columns)
  const contactGroups = [
    [7, 8, 9, 10],
    [11, 12, 13, 14],
    [15, 16, 17, 18],
    [23, 24, 25, 26],
    [27, 28, 29, 30],
    [31, 32, 33, 34],
    [35, 36, 37, 38],
  ];

  let importedCompanies = 0;
  let importedContacts = 0;
  let importedOpps = 0;

  for (let rowNum = 3; rowNum <= sheet.rowCount; rowNum++) {
    const row = sheet.getRow(rowNum);
    const companyName = cellText(row.getCell(3).value);
    if (!companyName) continue;

    const rawCustId = cellText(row.getCell(2).value);
    const erpCustomerId = rawCustId && /^\d+$/.test(rawCustId) ? Number(rawCustId) : null;
    const address = cellText(row.getCell(4).value) || null;
    const city = cellText(row.getCell(5).value) || null;
    const country = cellText(row.getCell(6).value) || 'Canada';
    const website = cellText(row.getCell(19).value) || null;
    const customerType = mapCustomerType(cellText(row.getCell(20).value));
    const salesPersonName = cellText(row.getCell(21).value).toLowerCase();
    const holderName = cellText(row.getCell(22).value).toLowerCase();

    const salesPersonId = userByName.get(salesPersonName) || adminId;
    const accountHolderId = userByName.get(holderName) || null;

    const domainSet = new Set();
    const webDom = extractDomain(website);
    if (webDom) domainSet.add(webDom);

    const contactsToInsert = [];
    contactGroups.forEach(([cName, cTitle, cEmail, cPhone], idx) => {
      const fullName = cellText(row.getCell(cName).value);
      const title = cellText(row.getCell(cTitle).value);
      const email = cellText(row.getCell(cEmail).value).toLowerCase();
      const phone = cellText(row.getCell(cPhone).value);
      if (fullName || email || phone) {
        const dom = extractDomain(email);
        if (dom) domainSet.add(dom);
        contactsToInsert.push({
          fullName: fullName || email || 'Contact',
          title: title || null,
          roleTag: idx === 0 ? 'PRIMARY' : 'OTHER',
          email: email || null,
          phone: phone || null,
        });
      }
    });

    const [compRes] = await conn.execute(
      `INSERT INTO crm_companies
        (erp_company_id, erp_customer_id, name, normalized_name, customer_type, address, city, country, region, subregion,
         website, email_domains, sales_person_id, account_holder_id, team_id, visibility, lead_source, created_by)
       VALUES (3, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TEAM', 'Canada CRM Import', ?)`,
      [
        erpCustomerId,
        companyName,
        normalizeName(companyName),
        customerType,
        address,
        city,
        country,
        canadaRegion,
        canadaSubregion,
        website,
        Array.from(domainSet).join(',') || null,
        salesPersonId,
        accountHolderId,
        canadaTeamId,
        adminId,
      ],
    );
    const companyId = Number(compRes.insertId);
    importedCompanies++;

    let primaryContactId = null;
    for (let i = 0; i < contactsToInsert.length; i++) {
      const ct = contactsToInsert[i];
      const [cRes] = await conn.execute(
        `INSERT INTO crm_contacts
          (company_id, erp_company_id, full_name, title, role_tag, email, phone, country, region, owner_id, team_id, visibility)
         VALUES (?, 3, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TEAM')`,
        [
          companyId,
          ct.fullName,
          ct.title,
          ct.roleTag,
          ct.email,
          ct.phone,
          country,
          canadaRegion,
          salesPersonId,
          canadaTeamId,
        ],
      );
      if (i === 0) primaryContactId = Number(cRes.insertId);
      importedContacts++;
    }

    if (customerType === 'POTENTIAL' || customerType === 'SAMPLE') {
      const st = customerType === 'SAMPLE' ? sampleStage : potentialStage;
      const sampleEst = customerType === 'SAMPLE' ? 25000 : 15000;
      await conn.execute(
        `INSERT INTO crm_opportunities
          (erp_company_id, company_id, contact_id, stage_id, title, amount, currency, amount_usd,
           win_probability, expected_close_date, status, owner_id, team_id, visibility, created_by)
         VALUES (3, ?, ?, ?, ?, ?, 'USD', ?, ?, DATE_ADD(CURDATE(), INTERVAL 45 DAY), 'OPEN', ?, ?, 'TEAM', ?)`,
        [
          companyId,
          primaryContactId,
          st.id,
          `${companyName} — ${customerType === 'SAMPLE' ? 'Sample Follow-up' : 'New Business'}`,
          sampleEst,
          sampleEst,
          st.default_win_pct,
          salesPersonId,
          canadaTeamId,
          adminId,
        ],
      );
      importedOpps++;
    }
  }

  console.log(
    `   Imported ${importedCompanies} companies, ${importedContacts} contacts, ${importedOpps} opportunities.`,
  );
  await conn.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
