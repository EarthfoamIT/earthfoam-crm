import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { DbService } from '../db/db.service';
import { ErpBridgeService } from '../erp-bridge/erp-bridge.service';
import {
  CrmAuthUser,
  buildCompanyVisibilityWhere,
  normalizeCompanyName,
  sanitizeEmailDomains,
  splitCsv,
} from '../common/visibility.util';

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function cleanEmailBodyForAi(raw: string, maxChars = 2200): string {
  if (!raw) return '';
  let text = String(raw).replace(/\r\n/g, '\n');

  // Strip common quoted reply headers and everything after them
  const quoteMarkers = [
    /\nOn .+wrote:\s*\n/i,
    /\n-{2,}\s*Original Message\s*-{2,}/i,
    /\nFrom:\s.+\nSent:\s.+\nTo:\s.+/i,
    /\n_{5,}\s*\nFrom:\s.+/i,
  ];
  for (const marker of quoteMarkers) {
    const idx = text.search(marker);
    if (idx > 0) {
      text = text.slice(0, idx);
    }
  }

  // Drop '>' quoted lines and collapse excessive whitespace
  text = text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (text.length > maxChars) {
    text = `${text.slice(0, maxChars).trimEnd()}... [truncated]`;
  }
  return text;
}

@Injectable()
export class CompaniesService {
  constructor(
    private readonly db: DbService,
    private readonly erpBridge: ErpBridgeService,
    private readonly config: ConfigService,
  ) {}

  private async resolveDefaultTeamId(
    erpCompanyId: number,
    region: string | null,
    country: string | null,
  ): Promise<number | null> {
    if (erpCompanyId === 7) {
      const rows = await this.db.query<any[]>(
        `SELECT id FROM crm_teams WHERE erp_company_id = 7 AND is_active = 1 ORDER BY id ASC LIMIT 1`,
      );
      return rows?.[0]?.id ? Number(rows[0].id) : null;
    }

    const cleanRegion = String(region || '').trim();
    const cleanCountry = String(country || '').trim().toLowerCase();
    if (!cleanRegion) return null;

    if (cleanRegion === 'Northern America') {
      const wantCanada = cleanCountry === 'canada';
      const rows = await this.db.query<any[]>(
        `SELECT id, name FROM crm_teams WHERE erp_company_id = 3 AND region = 'Northern America' AND is_active = 1 ORDER BY id ASC`,
      );
      const match =
        rows.find((t) =>
          wantCanada
            ? String(t.name || '').toLowerCase().includes('canada')
            : !String(t.name || '').toLowerCase().includes('canada'),
        ) || rows[0];
      return match?.id ? Number(match.id) : null;
    }

    const lookupRegion = cleanRegion === 'Australia' ? 'Oceania' : cleanRegion;
    const rows = await this.db.query<any[]>(
      `SELECT id FROM crm_teams WHERE erp_company_id = 3 AND region = ? AND is_active = 1 ORDER BY id ASC LIMIT 1`,
      [lookupRegion],
    );
    return rows?.[0]?.id ? Number(rows[0].id) : null;
  }

  async list(user: CrmAuthUser, query: Record<string, string>) {
    const requestedDiv = query.division ? Number(query.division) : null;
    const vis = buildCompanyVisibilityWhere(user, 'c', requestedDiv);
    const clauses = [vis.sql];
    const params = [...vis.params];

    const searchTerm = query.search ? query.search.trim() : '';
    const selectParams: any[] = [];
    let matchedContactsSelect = 'NULL AS matched_contacts';

    if (searchTerm) {
      const q = `%${searchTerm}%`;
      clauses.push(
        `(c.name LIKE ? OR c.city LIKE ? OR c.country LIKE ? OR c.erp_customer_code LIKE ? OR EXISTS (SELECT 1 FROM crm_contacts ct WHERE ct.company_id = c.id AND ct.deleted_at IS NULL AND (ct.full_name LIKE ? OR ct.email LIKE ?)))`,
      );
      params.push(q, q, q, q, q, q);
      matchedContactsSelect = `(SELECT GROUP_CONCAT(ct.full_name ORDER BY ct.id SEPARATOR ', ') FROM crm_contacts ct WHERE ct.company_id = c.id AND ct.deleted_at IS NULL AND (ct.full_name LIKE ? OR ct.email LIKE ?)) AS matched_contacts`;
      selectParams.push(q, q);
    }

    const regions = splitCsv(query.region);
    if (regions.length > 0) {
      clauses.push(`c.region IN (${regions.map(() => '?').join(',')})`);
      params.push(...regions);
    }

    const countries = splitCsv(query.country);
    if (countries.length > 0) {
      clauses.push(`c.country IN (${countries.map(() => '?').join(',')})`);
      params.push(...countries);
    }

    const types = splitCsv(query.customerType);
    if (types.length > 0) {
      clauses.push(`c.customer_type IN (${types.map(() => '?').join(',')})`);
      params.push(...types);
    }

    if (query.salesPersonId) {
      clauses.push(`c.sales_person_id = ?`);
      params.push(Number(query.salesPersonId));
    }

    const sql = `
      SELECT
        c.*,
        sp.full_name AS sales_person_name,
        ah.full_name AS account_holder_name,
        t.name AS team_name,
        ${matchedContactsSelect},
        (SELECT COUNT(*) FROM crm_contacts ct WHERE ct.company_id = c.id AND ct.deleted_at IS NULL) AS contact_count,
        (SELECT COUNT(*) FROM crm_opportunities op WHERE op.company_id = c.id AND op.deleted_at IS NULL AND op.status = 'OPEN') AS open_opp_count,
        (SELECT COALESCE(SUM(op.amount_usd), 0) FROM crm_opportunities op WHERE op.company_id = c.id AND op.deleted_at IS NULL AND op.status = 'OPEN') AS open_opp_usd,
        NULLIF(GREATEST(
          COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.company_id = c.id), '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.company_id = c.id), '1970-01-01 00:00:00')
        ), '1970-01-01 00:00:00') AS last_interacted_at,
        ((SELECT COUNT(*) FROM crm_emails e WHERE e.company_id = c.id) +
         (SELECT COUNT(*) FROM crm_activities a WHERE a.company_id = c.id)) AS interaction_count,
        ((SELECT COUNT(DISTINCT DATE(e.sent_at)) FROM crm_emails e WHERE e.company_id = c.id) +
         (SELECT COUNT(DISTINCT DATE(a.created_at)) FROM crm_activities a WHERE a.company_id = c.id
          AND NOT EXISTS (SELECT 1 FROM crm_emails e2 WHERE e2.company_id = c.id AND DATE(e2.sent_at) = DATE(a.created_at)))) AS interactive_days
      FROM crm_companies c
      LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
      LEFT JOIN crm_users ah ON ah.id = c.account_holder_id
      LEFT JOIN crm_teams t ON t.id = c.team_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY c.updated_at DESC, c.id DESC
      LIMIT 5000
    `;

    const rows = await this.db.query<any[]>(sql, [...selectParams, ...params]);
    const nowMs = Date.now();
    return rows.map((r) => ({
      ...r,
      inactive_days: r.last_interacted_at
        ? Math.max(0, Math.floor((nowMs - new Date(r.last_interacted_at).getTime()) / 86_400_000))
        : null,
    }));
  }

  async getOne(user: CrmAuthUser, id: number) {
    const vis = buildCompanyVisibilityWhere(user, 'c', null);
    const rows = await this.db.query<any[]>(
      `SELECT c.*, sp.full_name AS sales_person_name, ah.full_name AS account_holder_name, t.name AS team_name
       FROM crm_companies c
       LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
       LEFT JOIN crm_users ah ON ah.id = c.account_holder_id
       LEFT JOIN crm_teams t ON t.id = c.team_id
       WHERE c.id = ? AND ${vis.sql}
       LIMIT 1`,
      [id, ...vis.params],
    );
    const company = rows?.[0];
    if (!company) throw new NotFoundException('Company not found or access denied.');

    const [contacts, opportunities, activities, access, emails] = await Promise.all([
      this.db.query(
        `SELECT * FROM crm_contacts WHERE company_id = ? AND deleted_at IS NULL ORDER BY id ASC`,
        [id],
      ),
      this.db.query(
        `SELECT o.*, s.stage_name, u.full_name AS owner_name
         FROM crm_opportunities o
         LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
         LEFT JOIN crm_users u ON u.id = o.owner_id
         WHERE o.company_id = ? AND o.deleted_at IS NULL
         ORDER BY o.created_at DESC`,
        [id],
      ),
      this.db.query(
        `SELECT a.*, u.full_name AS created_by_name
         FROM crm_activities a
         LEFT JOIN crm_users u ON u.id = a.created_by
         WHERE a.company_id = ?
         ORDER BY a.created_at DESC
         LIMIT 50`,
        [id],
      ),
      this.db.query(
        `SELECT ca.*, t.name AS team_name, u.full_name AS user_name
         FROM crm_company_access ca
         LEFT JOIN crm_teams t ON t.id = ca.team_id
         LEFT JOIN crm_users u ON u.id = ca.user_id
         WHERE ca.company_id = ?`,
        [id],
      ),
      this.db.query<any[]>(
        `SELECT
           e.*,
           u.id AS rep_user_id,
           u.full_name AS rep_name,
           ct.full_name AS contact_name,
           ct.title AS contact_title
         FROM crm_emails e
         LEFT JOIN crm_mail_accounts ma ON ma.id = e.mail_account_id
         LEFT JOIN crm_users u ON u.id = ma.user_id
         LEFT JOIN crm_contacts ct ON ct.id = e.contact_id
         WHERE e.company_id = ?
         ORDER BY e.sent_at DESC`,
        [id],
      ),
    ]);

    let attachmentsByEmail = new Map<number, any[]>();
    if (emails.length > 0) {
      const emailIds = emails.map((e) => Number(e.id));
      const atts = await this.db.query<any[]>(
        `SELECT * FROM crm_email_attachments WHERE email_id IN (${emailIds.map(() => '?').join(',')})`,
        emailIds,
      );
      for (const att of atts) {
        const eid = Number(att.email_id);
        if (!attachmentsByEmail.has(eid)) attachmentsByEmail.set(eid, []);
        attachmentsByEmail.get(eid)!.push(att);
      }
    }

    const enrichedEmails = emails.map((e) => ({
      ...e,
      attachments: attachmentsByEmail.get(Number(e.id)) || [],
    }));

    return { company, contacts, opportunities, activities, access, emails: enrichedEmails };
  }

  async listEmails(user: CrmAuthUser, query: Record<string, string>) {
    const requestedDiv = query.division ? Number(query.division) : null;
    const vis = buildCompanyVisibilityWhere(user, 'c', requestedDiv);
    const clauses = [vis.sql, 'e.company_id IS NOT NULL'];
    const params: any[] = [...vis.params];

    if (query.companyId) {
      clauses.push('e.company_id = ?');
      params.push(Number(query.companyId));
    }
    if (query.repId) {
      clauses.push('ma.user_id = ?');
      params.push(Number(query.repId));
    }
    if (query.onlyPinned === 'true') {
      clauses.push('e.is_pinned = 1');
    }
    if (query.onlyAttachments === 'true') {
      clauses.push('e.has_attachments = 1');
    }
    if (query.search) {
      const q = `%${query.search.trim()}%`;
      clauses.push(
        '(e.subject LIKE ? OR e.snippet LIKE ? OR e.body_text LIKE ? OR c.name LIKE ? OR e.from_email LIKE ?)',
      );
      params.push(q, q, q, q, q);
    }

    const emails = await this.db.query<any[]>(
      `SELECT
         e.*,
         c.name AS company_name,
         c.country AS company_country,
         u.id AS rep_user_id,
         u.full_name AS rep_name,
         ct.full_name AS contact_name,
         ct.title AS contact_title
       FROM crm_emails e
       INNER JOIN crm_companies c ON c.id = e.company_id
       LEFT JOIN crm_mail_accounts ma ON ma.id = e.mail_account_id
       LEFT JOIN crm_users u ON u.id = ma.user_id
       LEFT JOIN crm_contacts ct ON ct.id = e.contact_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY e.sent_at DESC
       LIMIT 500`,
      params,
    );

    const attachmentsByEmail = new Map<number, any[]>();
    if (emails.length > 0) {
      const emailIds = emails.map((e) => Number(e.id));
      const atts = await this.db.query<any[]>(
        `SELECT * FROM crm_email_attachments WHERE email_id IN (${emailIds.map(() => '?').join(',')})`,
        emailIds,
      );
      for (const att of atts) {
        const eid = Number(att.email_id);
        if (!attachmentsByEmail.has(eid)) attachmentsByEmail.set(eid, []);
        attachmentsByEmail.get(eid)!.push(att);
      }
    }

    return emails.map((e) => ({
      ...e,
      attachments: attachmentsByEmail.get(Number(e.id)) || [],
    }));
  }

  async create(user: CrmAuthUser, body: any) {
    const name = String(body?.name || '').trim();
    if (!name) throw new BadRequestException('Company name is required.');

    const erpCompanyId =
      user.role === 'SUPER_ADMIN'
        ? Number(body?.erp_company_id || 3)
        : (user.erp_company_id ?? 3);

    const normalized = normalizeCompanyName(name);
    const { valid: emailDomains, blocked } = sanitizeEmailDomains(body?.email_domains);
    if (blocked.length > 0) {
      throw new BadRequestException(
        `Public or internal domains cannot be used as company domains: ${blocked.join(', ')}`,
      );
    }

    const visibility = body?.visibility || 'TEAM';
    if (
      visibility === 'TEAM' &&
      (!body?.shared_team_ids || body.shared_team_ids.length === 0) &&
      (!body?.shared_user_ids || body.shared_user_ids.length === 0) &&
      user.teamIds.length === 0
    ) {
      throw new BadRequestException('Teams & People visibility requires at least one team or person.');
    }

    let country = body?.country ? String(body.country).trim() : null;
    let region = body?.region ? String(body.region).trim() : null;
    let subregion = body?.subregion ? String(body.subregion).trim() : null;

    if (country && (!region || !subregion)) {
      const geo = await this.db.query<any[]>(
        `SELECT country, region, subregion FROM crm_countries WHERE LOWER(country) = LOWER(?) LIMIT 1`,
        [country],
      );
      if (geo?.[0]) {
        country = geo[0].country;
        region = geo[0].region;
        subregion = geo[0].subregion;
      }
    }

    const customerType = body?.customer_type || 'POTENTIAL';
    const salesPersonId = body?.sales_person_id ? Number(body.sales_person_id) : user.id;
    const accountHolderId = body?.account_holder_id ? Number(body.account_holder_id) : null;
    const teamId = body?.team_id ? Number(body.team_id) : user.teamIds[0] || null;

    return this.db.transaction(async (conn) => {
      const [res]: any = await conn.execute(
        `INSERT INTO crm_companies
          (erp_company_id, name, normalized_name, customer_type, address, city, country, region, subregion,
           website, email_domains, sales_person_id, account_holder_id, team_id, visibility, lead_source, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          erpCompanyId,
          name,
          normalized,
          customerType,
          body?.address || null,
          body?.city || null,
          country,
          region,
          subregion,
          body?.website || null,
          emailDomains || null,
          salesPersonId,
          accountHolderId,
          teamId,
          visibility,
          body?.lead_source || null,
          body?.notes || null,
          user.id,
        ],
      );
      const companyId = Number(res.insertId);

      for (const tid of body?.shared_team_ids || []) {
        await conn.execute(
          `INSERT IGNORE INTO crm_company_access (company_id, team_id) VALUES (?, ?)`,
          [companyId, Number(tid)],
        );
      }
      for (const uid of body?.shared_user_ids || []) {
        await conn.execute(
          `INSERT IGNORE INTO crm_company_access (company_id, user_id) VALUES (?, ?)`,
          [companyId, Number(uid)],
        );
      }

      // Contact Persons on creation (supports multiple contacts + legacy primary_contact)
      const incomingContacts: any[] = Array.isArray(body?.contacts)
        ? body.contacts
        : body?.primary_contact?.full_name
          ? [{ ...body.primary_contact, role_tag: 'PRIMARY' }]
          : [];

      for (let i = 0; i < incomingContacts.length; i++) {
        const pc = incomingContacts[i];
        const fullName = String(pc?.full_name || '').trim();
        if (!fullName) continue;
        const em = pc?.email ? String(pc.email).trim().toLowerCase() : null;
        const ph = pc?.phone ? String(pc.phone).trim() : null;
        if (!em && !ph) {
          throw new BadRequestException(
            `Contact "${fullName}" requires either an email address or a phone number.`,
          );
        }
        await conn.execute(
          `INSERT INTO crm_contacts
            (company_id, erp_company_id, full_name, title, role_tag, email, phone, country, region, owner_id, team_id, visibility)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            companyId,
            erpCompanyId,
            fullName,
            pc?.title || null,
            pc?.role_tag || (i === 0 ? 'PRIMARY' : 'OTHER'),
            em,
            ph,
            country,
            region,
            salesPersonId,
            teamId,
            visibility,
          ],
        );
      }

      await conn.execute(
        `INSERT INTO crm_activities (company_id, activity_type, subject, body, created_by)
         VALUES (?, 'NOTE', 'Company Created', ?, ?)`,
        [companyId, `Created as ${customerType}`, user.id],
      );

      return { id: companyId, name, customer_type: customerType };
    });
  }

  async update(user: CrmAuthUser, id: number, body: any) {
    await this.getOne(user, id);

    const fields: string[] = [];
    const params: any[] = [];

    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) throw new BadRequestException('Company name cannot be empty.');
      fields.push('name = ?', 'normalized_name = ?');
      params.push(name, normalizeCompanyName(name));
    }
    for (const col of [
      'customer_type',
      'address',
      'city',
      'country',
      'region',
      'subregion',
      'website',
      'visibility',
      'lead_source',
      'notes',
    ]) {
      if (body[col] !== undefined) {
        fields.push(`${col} = ?`);
        params.push(body[col] === '' ? null : body[col]);
      }
    }
    if (body.email_domains !== undefined) {
      const { valid, blocked } = sanitizeEmailDomains(body.email_domains);
      if (blocked.length > 0) {
        throw new BadRequestException(`Blocked domain(s): ${blocked.join(', ')}`);
      }
      fields.push('email_domains = ?');
      params.push(valid || null);
    }
    for (const fk of ['sales_person_id', 'account_holder_id', 'team_id']) {
      if (body[fk] !== undefined) {
        fields.push(`${fk} = ?`);
        params.push(body[fk] ? Number(body[fk]) : null);
      }
    }

    if (fields.length > 0) {
      params.push(id);
      await this.db.execute(`UPDATE crm_companies SET ${fields.join(', ')} WHERE id = ?`, params);
    }

    if (Array.isArray(body.shared_team_ids) || Array.isArray(body.shared_user_ids)) {
      await this.db.execute(`DELETE FROM crm_company_access WHERE company_id = ?`, [id]);
      for (const tid of body.shared_team_ids || []) {
        await this.db.execute(
          `INSERT IGNORE INTO crm_company_access (company_id, team_id) VALUES (?, ?)`,
          [id, Number(tid)],
        );
      }
      for (const uid of body.shared_user_ids || []) {
        await this.db.execute(
          `INSERT IGNORE INTO crm_company_access (company_id, user_id) VALUES (?, ?)`,
          [id, Number(uid)],
        );
      }
    }

    return this.getOne(user, id);
  }

  async softDelete(user: CrmAuthUser, id: number) {
    await this.getOne(user, id);
    await this.db.execute(`UPDATE crm_companies SET deleted_at = NOW() WHERE id = ?`, [id]);
    return { ok: true, id };
  }

  async promote(user: CrmAuthUser, id: number, targetType: 'SAMPLE' | 'CURRENT') {
    const { company, contacts } = await this.getOne(user, id);
    if (!['SAMPLE', 'CURRENT'].includes(targetType)) {
      throw new BadRequestException('Promotion target must be SAMPLE or CURRENT.');
    }

    const primaryContact = contacts?.[0];
    const erpRes = await this.erpBridge.promoteCompany({
      companyId: Number(company.erp_company_id || 3),
      targetType,
      erpCustomerId: company.erp_customer_id ? Number(company.erp_customer_id) : null,
      name: company.name,
      address: company.address || undefined,
      city: company.city || undefined,
      country: company.country || undefined,
      region: company.region || undefined,
      email: primaryContact?.email || undefined,
      phone: primaryContact?.phone || undefined,
      createdBy: user.full_name || user.email,
    });

    const col = targetType === 'SAMPLE' ? 'promoted_sample_at' : 'promoted_customer_at';

    await this.db.execute(
      `UPDATE crm_companies
       SET customer_type = ?, erp_customer_id = ?, erp_customer_code = ?, ${col} = NOW()
       WHERE id = ?`,
      [targetType, erpRes.erpCustomerId, erpRes.erpCustomerCode || null, id],
    );

    await this.db.execute(
      `INSERT INTO crm_activities (company_id, activity_type, subject, body, created_by)
       VALUES (?, 'PROMOTION', ?, ?, ?)`,
      [
        id,
        `Promoted to ${targetType}`,
        `ERP Customer #${erpRes.erpCustomerId} (Code: ${erpRes.erpCustomerCode || '—'}, Co. ${company.erp_company_id})`,
        user.id,
      ],
    );

    return this.getOne(user, id);
  }

  async syncFromErp(user: CrmAuthUser, divisionInput?: number) {
    const divisions =
      user.role === 'SUPER_ADMIN'
        ? divisionInput === 3 || divisionInput === 7
          ? [divisionInput]
          : [3, 7]
        : [user.erp_company_id ?? 3];

    let syncedNew = 0;
    let updatedExisting = 0;
    let contactsAdded = 0;

    const countryRows = await this.db.query<any[]>(
      `SELECT country, region, subregion FROM crm_countries`,
    );
    const geoMap = new Map(
      countryRows.map((g) => [String(g.country).toLowerCase(), g]),
    );

    for (const div of divisions) {
      const erpRows = await this.erpBridge.fetchErpCustomers(div);
      for (const erp of erpRows) {
        const name = String(erp.name || '').trim();
        if (!name) continue;
        const norm = normalizeCompanyName(name);
        const erpId = Number(erp.id);
        const cscode = erp.cscode ? String(erp.cscode).trim() : null;
        const customerType = erp.custSup === 'C' ? 'CURRENT' : 'SAMPLE';

        const existing = await this.db.query<any[]>(
          `SELECT id, erp_customer_id, email_domains FROM crm_companies
           WHERE erp_company_id = ? AND deleted_at IS NULL
             AND (erp_customer_id = ? OR normalized_name = ?)
           ORDER BY (erp_customer_id = ?) DESC
           LIMIT 1`,
          [div, erpId, norm, erpId],
        );

        const parsedEmails = Array.from(
          new Set(
            String(erp.email || '')
              .split(/[;,\s]+/)
              .map((s) => s.trim().toLowerCase())
              .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)),
          ),
        );
        const { valid: parsedDomains } = sanitizeEmailDomains(parsedEmails.join(','));

        let companyId: number;
        if (existing?.[0]) {
          companyId = Number(existing[0].id);
          const mergedDomains = Array.from(
            new Set([...splitCsv(existing[0].email_domains), ...splitCsv(parsedDomains)]),
          ).join(',');
          // Clear any soft-deleted row holding this erp_customer_id to avoid unique constraint collisions
          await this.db.execute(
            `UPDATE crm_companies SET erp_customer_id = NULL, erp_customer_code = NULL
             WHERE erp_company_id = ? AND erp_customer_id = ? AND deleted_at IS NOT NULL AND id <> ?`,
            [div, erpId, companyId],
          );
          const activeHolder = await this.db.query<any[]>(
            `SELECT id FROM crm_companies
             WHERE erp_company_id = ? AND erp_customer_id = ? AND deleted_at IS NULL AND id <> ? LIMIT 1`,
            [div, erpId, companyId],
          );
          if (activeHolder?.[0]) {
            await this.db.execute(
              `UPDATE crm_companies
               SET customer_type = ?,
                   email_domains = COALESCE(NULLIF(?, ''), email_domains)
               WHERE id = ?`,
              [customerType, mergedDomains, companyId],
            );
          } else {
            await this.db.execute(
              `UPDATE crm_companies
               SET erp_customer_id = ?,
                   erp_customer_code = COALESCE(?, erp_customer_code),
                   customer_type = ?,
                   email_domains = COALESCE(NULLIF(?, ''), email_domains)
               WHERE id = ?`,
              [erpId, cscode, customerType, mergedDomains, companyId],
            );
          }
          updatedExisting++;
        } else {
          // Respect soft-deleted ERP records: if this ERP customer was intentionally deleted, skip re-inserting
          const softDeleted = await this.db.query<any[]>(
            `SELECT id FROM crm_companies WHERE erp_company_id = ? AND erp_customer_id = ? AND deleted_at IS NOT NULL LIMIT 1`,
            [div, erpId],
          );
          if (softDeleted?.[0]) continue;
          const rawCountry = erp.country ? String(erp.country).trim() : '';
          const geo = rawCountry ? geoMap.get(rawCountry.toLowerCase()) : null;
          const country = geo ? geo.country : rawCountry || null;
          const region = geo ? geo.region : erp.region || null;
          const subregion = geo ? geo.subregion : null;
          const fullAddr = [erp.add1, erp.add2, erp.add3]
            .map((x) => (x ? String(x).trim() : ''))
            .filter(Boolean)
            .join(', ');

          const defaultTeamId = await this.resolveDefaultTeamId(div, region, country);

          const res = await this.db.execute(
            `INSERT INTO crm_companies
              (erp_company_id, erp_customer_id, erp_customer_code, name, normalized_name, customer_type,
               address, city, country, region, subregion, email_domains, team_id, visibility, lead_source, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TEAM', 'ERP Sync', ?)`,
            [
              div,
              erpId,
              cscode,
              name,
              norm,
              customerType,
              fullAddr || null,
              erp.city || null,
              country,
              region,
              subregion,
              parsedDomains || null,
              defaultTeamId,
              user.id,
            ],
          );
          companyId = Number(res.insertId);
          if (defaultTeamId) {
            await this.db.execute(
              `INSERT INTO crm_company_access (company_id, team_id)
               SELECT ?, ? WHERE NOT EXISTS (
                 SELECT 1 FROM crm_company_access WHERE company_id = ? AND team_id = ?
               )`,
              [companyId, defaultTeamId, companyId, defaultTeamId],
            );
          }
          syncedNew++;
        }

        const inferRole = (email: string, idx: number) => {
          const local = email.split('@')[0] || '';
          if (idx === 0) return 'PRIMARY';
          if (/account|finance|billing|pay/.test(local)) return 'FINANCE';
          if (/purchas|procure|buy/.test(local)) return 'PURCHASING';
          if (/logistic|ship|freight|import|export/.test(local)) return 'LOGISTICS';
          if (/market|promo|brand/.test(local)) return 'MARKETING';
          return 'OTHER';
        };

        for (let idx = 0; idx < parsedEmails.length; idx++) {
          const em = parsedEmails[idx];
          const dup = await this.db.query<any[]>(
            `SELECT id FROM crm_contacts WHERE company_id = ? AND LOWER(email) = ? AND deleted_at IS NULL LIMIT 1`,
            [companyId, em],
          );
          if (dup.length === 0) {
            const compRows = await this.db.query<any[]>(
              `SELECT team_id FROM crm_companies WHERE id = ? LIMIT 1`,
              [companyId],
            );
            const contactTeamId = compRows?.[0]?.team_id ? Number(compRows[0].team_id) : null;
            await this.db.execute(
              `INSERT INTO crm_contacts
                (company_id, erp_company_id, full_name, role_tag, email, phone, country, team_id, visibility)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'TEAM')`,
              [
                companyId,
                div,
                name.slice(0, 200),
                inferRole(em, idx),
                em,
                (erp.tel || erp.mobile || '').slice(0, 60) || null,
                erp.country || null,
                contactTeamId,
              ],
            );
            contactsAdded++;
          }
        }
      }
    }

    return { divisions, syncedNew, updatedExisting, contactsAdded };
  }

  async checkDuplicate(user: CrmAuthUser, rawName: string, divisionInput?: number) {
    const name = String(rawName || '').trim();
    const normInput = normalizeCompanyName(name);
    if (!normInput || normInput.length < 3) return [];

    const erpCompanyId =
      user.role === 'SUPER_ADMIN'
        ? Number(divisionInput || 3)
        : (user.erp_company_id ?? 3);

    const rows = await this.db.query<any[]>(
      `SELECT id, name, normalized_name, country, customer_type, erp_customer_code
       FROM crm_companies
       WHERE deleted_at IS NULL AND erp_company_id = ?`,
      [erpCompanyId],
    );

    const matches: any[] = [];
    for (const r of rows) {
      const targetNorm = String(r.normalized_name || normalizeCompanyName(r.name));
      if (!targetNorm) continue;
      const maxLen = Math.max(normInput.length, targetNorm.length);
      const dist = levenshtein(normInput, targetNorm);
      const similarity = Math.round((1 - dist / maxLen) * 100);
      if (similarity >= 90) {
        matches.push({
          id: Number(r.id),
          name: r.name,
          country: r.country,
          customer_type: r.customer_type,
          erp_customer_code: r.erp_customer_code,
          similarity,
        });
      }
    }

    return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 5);
  }

  async getImportTemplate(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow([
      'No', 'ERP Customer ID', 'Company Name', 'Address', 'City', 'Country',
      'Contact Person 1 Name', 'Contact Person 1 Title', 'Contact Person 1 Email', 'Contact Person 1 Phone',
      'Contact Person 2 Name', 'Contact Person 2 Title', 'Contact Person 2 Email', 'Contact Person 2 Phone',
      'Contact Person 3 Name', 'Contact Person 3 Title', 'Contact Person 3 Email', 'Contact Person 3 Phone',
      'Website', 'Customer Type', 'Sales Person', 'Account Holder',
    ]);
    ws.addRow([
      '#', 'Optional', 'Required', 'Street', 'City', 'Country',
      'Name', 'Title', 'Email', 'Phone',
      'Name', 'Title', 'Email', 'Phone',
      'Name', 'Title', 'Email', 'Phone',
      'Domain / URL', 'Potential / Sample / Current', 'Rep Name', 'Holder Name',
    ]);
    ws.addRow([
      1, '', 'Example Foam Beds Ltd', '123 Maple Street', 'Toronto', 'Canada',
      'John Doe', 'Purchasing Manager', 'john@examplefoambeds.com', '+1 416 555 0101',
      'Jane Smith', 'Accounts', 'accounts@examplefoambeds.com', '+1 416 555 0102',
      '', '', '', '',
      'https://examplefoambeds.com', 'Potential', '', '',
    ]);
    ws.getRow(1).font = { bold: true };
    ws.getRow(2).font = { italic: true };
    ws.columns.forEach((col) => { col.width = 22; });
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async getAttachmentPresignedUrl(user: CrmAuthUser, attId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT a.*, e.company_id
       FROM crm_email_attachments a
       INNER JOIN crm_emails e ON e.id = a.email_id
       WHERE a.id = ? LIMIT 1`,
      [attId],
    );
    const att = rows?.[0];
    if (!att) throw new NotFoundException('Attachment not found.');
    if (att.company_id) {
      await this.getOne(user, Number(att.company_id));
    }
    if (!att.s3_key) {
      throw new BadRequestException('This attachment is metadata-only and has no stored file.');
    }

    const bucket = this.config.get<string>('AWS_S3_BUCKET', '');
    const region = this.config.get<string>('AWS_REGION', 'ap-southeast-1');
    const accessKey = this.config.get<string>('AWS_ACCESS_KEY_ID', '');
    const secretKey = this.config.get<string>('AWS_SECRET_ACCESS_KEY', '');
    if (!bucket || !accessKey || !secretKey) {
      throw new BadRequestException('Attachment storage (S3) is not configured.');
    }

    const awsEncode = (str: string) =>
      encodeURIComponent(str).replace(
        /[!'()*]/g,
        (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
      );

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const host = `${bucket}.s3.${region}.amazonaws.com`;
    const encodedKey = String(att.s3_key)
      .replace(/^\/+/, '')
      .split('/')
      .map((seg) => awsEncode(seg))
      .join('/');
    const canonicalUri = `/${encodedKey}`;
    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

    const queryEntries: [string, string][] = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${accessKey}/${credentialScope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', '300'],
      ['X-Amz-SignedHeaders', 'host'],
      [
        'response-content-disposition',
        `inline; filename="${String(att.filename || 'attachment').replace(/"/g, '')}"`,
      ],
    ];
    queryEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const canonicalQuery = queryEntries
      .map(([k, v]) => `${awsEncode(k)}=${awsEncode(v)}`)
      .join('&');
    const canonicalRequest = [
      'GET',
      canonicalUri,
      canonicalQuery,
      `host:${host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const url = `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
    return { url, filename: att.filename, mime_type: att.mime_type };
  }

  async togglePinEmail(user: CrmAuthUser, emailId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, company_id, is_pinned FROM crm_emails WHERE id = ? LIMIT 1`,
      [emailId],
    );
    const email = rows?.[0];
    if (!email) throw new NotFoundException('Email not found.');
    if (email.company_id) {
      await this.getOne(user, Number(email.company_id));
    }
    const nextPinned = email.is_pinned ? 0 : 1;
    await this.db.execute(`UPDATE crm_emails SET is_pinned = ? WHERE id = ?`, [nextPinned, emailId]);
    return { id: emailId, is_pinned: nextPinned };
  }

  async getErpSamples(user: CrmAuthUser, id: number) {
    const { company } = await this.getOne(user, id);
    return this.erpBridge.getCompanyErpSnapshot(
      Number(company.erp_company_id || 3),
      company.erp_customer_id ? Number(company.erp_customer_id) : null,
    );
  }

  async mergeCompanies(user: CrmAuthUser, sourceId: number, targetId: number) {
    if (!sourceId || !targetId || sourceId === targetId) {
      throw new BadRequestException('Select two different companies to merge.');
    }
    const { company: src } = await this.getOne(user, sourceId);
    const { company: tgt } = await this.getOne(user, targetId);

    const mergedDomains = Array.from(
      new Set([...splitCsv(tgt.email_domains), ...splitCsv(src.email_domains)]),
    ).join(',');

    return this.db.transaction(async (conn) => {
      await conn.execute(`UPDATE crm_contacts SET company_id = ? WHERE company_id = ?`, [
        targetId,
        sourceId,
      ]);
      await conn.execute(`UPDATE crm_opportunities SET company_id = ? WHERE company_id = ?`, [
        targetId,
        sourceId,
      ]);
      await conn.execute(`UPDATE crm_activities SET company_id = ? WHERE company_id = ?`, [
        targetId,
        sourceId,
      ]);
      await conn.execute(`UPDATE crm_emails SET company_id = ? WHERE company_id = ?`, [
        targetId,
        sourceId,
      ]);
      await conn.execute(`UPDATE crm_campaign_recipients SET company_id = ? WHERE company_id = ?`, [
        targetId,
        sourceId,
      ]);
      await conn.execute(
        `INSERT IGNORE INTO crm_company_access (company_id, team_id, user_id)
         SELECT ?, team_id, user_id FROM crm_company_access WHERE company_id = ?`,
        [targetId, sourceId],
      );

      await conn.execute(
        `UPDATE crm_companies
         SET deleted_at = NOW(), erp_customer_id = NULL, erp_customer_code = NULL
         WHERE id = ?`,
        [sourceId],
      );
      await conn.execute(
        `UPDATE crm_companies
         SET email_domains = ?,
             erp_customer_id = COALESCE(erp_customer_id, ?),
             erp_customer_code = COALESCE(erp_customer_code, ?)
         WHERE id = ?`,
        [mergedDomains || null, src.erp_customer_id, src.erp_customer_code, targetId],
      );

      await conn.execute(
        `INSERT INTO crm_activities (company_id, activity_type, subject, body, created_by)
         VALUES (?, 'NOTE', 'Merged Duplicate Company', ?, ?)`,
        [targetId, `Merged "${src.name}" (#${sourceId}) into "${tgt.name}" (#${targetId}).`, user.id],
      );

      return this.getOne(user, targetId);
    });
  }

  async importExcel(user: CrmAuthUser, buffer: Buffer, divisionInput?: number) {
    const erpCompanyId =
      user.role === 'SUPER_ADMIN'
        ? Number(divisionInput || 3)
        : (user.erp_company_id ?? 3);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const sheet = wb.worksheets[0];
    if (!sheet) throw new BadRequestException('Workbook has no sheets.');

    const cellText = (val: any): string => {
      if (val === null || val === undefined) return '';
      if (typeof val === 'object') {
        if (val.text) return String(val.text).trim();
        if (val.hyperlink) return String(val.text || val.hyperlink).replace(/^mailto:/i, '').trim();
        if (Array.isArray(val.richText)) return val.richText.map((r: any) => r.text).join('').trim();
      }
      return String(val).replace(/^'+/, '').trim();
    };

    const mapType = (raw: string) => {
      const s = raw.toLowerCase();
      if (s.includes('current')) return 'CURRENT';
      if (s.includes('sample')) return 'SAMPLE';
      if (s.includes('inactive')) return 'INACTIVE';
      if (s.includes('no longer')) return 'CLOSED';
      return 'POTENTIAL';
    };

    const users = await this.db.query<any[]>(`SELECT id, full_name FROM crm_users`);
    const userByName = new Map(users.map((u) => [String(u.full_name).toLowerCase(), Number(u.id)]));

    const contactGroups = [
      [7, 8, 9, 10],
      [11, 12, 13, 14],
      [15, 16, 17, 18],
      [23, 24, 25, 26],
      [27, 28, 29, 30],
      [31, 32, 33, 34],
      [35, 36, 37, 38],
    ];

    let imported = 0;
    let enriched = 0;
    let contactsAdded = 0;

    for (let rowNum = 3; rowNum <= sheet.rowCount; rowNum++) {
      const row = sheet.getRow(rowNum);
      const companyName = cellText(row.getCell(3).value);
      if (!companyName) continue;

      const rawCustId = cellText(row.getCell(2).value);
      const erpCustomerId = rawCustId && /^\d+$/.test(rawCustId) ? Number(rawCustId) : null;
      const address = cellText(row.getCell(4).value) || null;
      const city = cellText(row.getCell(5).value) || null;
      const countryInput = cellText(row.getCell(6).value) || null;
      const website = cellText(row.getCell(19).value) || null;
      const customerType = mapType(cellText(row.getCell(20).value));
      const salesPersonId = userByName.get(cellText(row.getCell(21).value).toLowerCase()) || user.id;
      const accountHolderId = userByName.get(cellText(row.getCell(22).value).toLowerCase()) || null;
      const norm = normalizeCompanyName(companyName);

      let country = countryInput;
      let region: string | null = null;
      let subregion: string | null = null;
      if (country) {
        const geo = await this.db.query<any[]>(
          `SELECT country, region, subregion FROM crm_countries WHERE LOWER(country) = LOWER(?) LIMIT 1`,
          [country],
        );
        if (geo?.[0]) {
          country = geo[0].country;
          region = geo[0].region;
          subregion = geo[0].subregion;
        }
      }

      const existing = await this.db.query<any[]>(
        `SELECT id FROM crm_companies
         WHERE erp_company_id = ? AND deleted_at IS NULL
           AND ((? IS NOT NULL AND erp_customer_id = ?) OR normalized_name = ?)
         LIMIT 1`,
        [erpCompanyId, erpCustomerId, erpCustomerId, norm],
      );

      let companyId: number;
      if (existing?.[0]) {
        companyId = Number(existing[0].id);
        enriched++;
      } else {
        const { valid: domains } = sanitizeEmailDomains(website);
        const res = await this.db.execute(
          `INSERT INTO crm_companies
            (erp_company_id, erp_customer_id, name, normalized_name, customer_type, address, city, country, region, subregion,
             website, email_domains, sales_person_id, account_holder_id, visibility, lead_source, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TEAM', 'Excel Import', ?)`,
          [
            erpCompanyId,
            erpCustomerId,
            companyName,
            norm,
            customerType,
            address,
            city,
            country,
            region,
            subregion,
            website,
            domains || null,
            salesPersonId,
            accountHolderId,
            user.id,
          ],
        );
        companyId = Number(res.insertId);
        imported++;
      }

      for (let i = 0; i < contactGroups.length; i++) {
        const [cName, cTitle, cEmail, cPhone] = contactGroups[i];
        const fullName = cellText(row.getCell(cName).value);
        const title = cellText(row.getCell(cTitle).value);
        const email = cellText(row.getCell(cEmail).value).toLowerCase();
        const phone = cellText(row.getCell(cPhone).value);
        if (!fullName && !email && !phone) continue;

        const dup = email
          ? await this.db.query<any[]>(
              `SELECT id FROM crm_contacts WHERE company_id = ? AND LOWER(email) = ? AND deleted_at IS NULL LIMIT 1`,
              [companyId, email],
            )
          : [];
        if (dup.length > 0) continue;

        await this.db.execute(
          `INSERT INTO crm_contacts
            (company_id, erp_company_id, full_name, title, role_tag, email, phone, country, region, owner_id, visibility)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TEAM')`,
          [
            companyId,
            erpCompanyId,
            fullName || email || 'Contact',
            title || null,
            i === 0 ? 'PRIMARY' : 'OTHER',
            email || null,
            phone || null,
            country,
            region,
            salesPersonId,
          ],
        );
        contactsAdded++;
      }
    }

    return { imported, enriched, contactsAdded };
  }

  async upsertFromErpWebhook(payload: {
    companyId?: number;
    erpCustomerId?: number;
    erpCustomerCode?: string;
    custSup?: string;
    name?: string;
    address?: string;
    city?: string;
    country?: string;
    region?: string;
    email?: string;
    phone?: string;
  }) {
    const erpCompanyId = Number(payload?.companyId);
    const erpCustomerId = Number(payload?.erpCustomerId);
    const custSup = String(payload?.custSup || '').trim().toUpperCase();
    const name = String(payload?.name || '').trim();

    if (![3, 7].includes(erpCompanyId) || !erpCustomerId || !name) {
      return { skipped: true, reason: 'missing-required-fields' };
    }
    if (custSup !== 'C' && custSup !== 'Z') {
      return { skipped: true, reason: 'non-approved-or-non-customer' };
    }

    const targetType = custSup === 'Z' ? 'SAMPLE' : 'CURRENT';
    const norm = name.toLowerCase().replace(/[^a-z0-9]/g, '');

    const existing = await this.db.query<any[]>(
      `SELECT id, customer_type, address, city, country, region, email_domains
       FROM crm_companies
       WHERE deleted_at IS NULL
         AND erp_company_id = ?
         AND (erp_customer_id = ? OR (? <> '' AND normalized_name = ?))
       ORDER BY (erp_customer_id = ?) DESC
       LIMIT 1`,
      [erpCompanyId, erpCustomerId, norm, norm, erpCustomerId],
    );

    const country = String(payload?.country || '').trim() || (erpCompanyId === 7 ? 'Sri Lanka' : null);
    let region = String(payload?.region || '').trim() || null;
    if (!region && country) {
      const regRows = await this.db.query<any[]>(
        `SELECT region FROM crm_countries WHERE LOWER(country) = LOWER(?) LIMIT 1`,
        [country],
      );
      region = regRows?.[0]?.region || (erpCompanyId === 7 ? 'Asia' : null);
    }

    const email = String(payload?.email || '').trim().toLowerCase() || null;
    const phone = String(payload?.phone || '').trim() || null;
    const domain =
      email && email.includes('@') && !['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'earthfoam.com', 'earthfoam.lk'].includes(email.split('@')[1])
        ? email.split('@')[1]
        : null;

    let crmCompanyId: number;
    let action: 'created' | 'updated';

    if (existing?.[0]) {
      const row = existing[0];
      crmCompanyId = Number(row.id);
      const nextType = row.customer_type === 'CURRENT' ? 'CURRENT' : targetType;
      await this.db.execute(
        `UPDATE crm_companies
         SET erp_customer_id = ?,
             erp_customer_code = COALESCE(NULLIF(?, ''), erp_customer_code),
             customer_type = ?,
             address = COALESCE(NULLIF(address, ''), ?),
             city = COALESCE(NULLIF(city, ''), ?),
             country = COALESCE(NULLIF(country, ''), ?),
             region = COALESCE(NULLIF(region, ''), ?),
             email_domains = COALESCE(NULLIF(email_domains, ''), ?),
             promoted_sample_at = COALESCE(promoted_sample_at, CASE WHEN ? = 'SAMPLE' THEN NOW() ELSE NULL END),
             promoted_customer_at = COALESCE(promoted_customer_at, CASE WHEN ? = 'CURRENT' THEN NOW() ELSE NULL END)
         WHERE id = ?`,
        [
          erpCustomerId,
          String(payload?.erpCustomerCode || '').trim(),
          nextType,
          String(payload?.address || '').trim() || null,
          String(payload?.city || '').trim() || null,
          country,
          region,
          domain,
          nextType,
          nextType,
          crmCompanyId,
        ],
      );
      action = 'updated';
    } else {
      const defaultTeamId = await this.resolveDefaultTeamId(erpCompanyId, region, country);
      const ins: any = await this.db.execute(
        `INSERT INTO crm_companies
          (erp_company_id, erp_customer_id, erp_customer_code, name, normalized_name, customer_type,
           address, city, country, region, email_domains, team_id, visibility, lead_source,
           promoted_sample_at, promoted_customer_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TEAM', 'ERP_WEBHOOK', ?, ?)`,
        [
          erpCompanyId,
          erpCustomerId,
          String(payload?.erpCustomerCode || '').trim() || null,
          name,
          norm,
          targetType,
          String(payload?.address || '').trim() || null,
          String(payload?.city || '').trim() || null,
          country,
          region,
          domain,
          defaultTeamId,
          targetType === 'SAMPLE' ? new Date() : null,
          targetType === 'CURRENT' ? new Date() : null,
        ],
      );
      crmCompanyId = Number(ins.insertId);
      if (defaultTeamId) {
        await this.db.execute(
          `INSERT INTO crm_company_access (company_id, team_id)
           SELECT ?, ? WHERE NOT EXISTS (
             SELECT 1 FROM crm_company_access WHERE company_id = ? AND team_id = ?
           )`,
          [crmCompanyId, defaultTeamId, crmCompanyId, defaultTeamId],
        );
      }
      action = 'created';
    }

    if (email || phone) {
      const dupCt = await this.db.query<any[]>(
        `SELECT id FROM crm_contacts
         WHERE company_id = ? AND deleted_at IS NULL
           AND ((? IS NOT NULL AND LOWER(email) = ?) OR (? IS NOT NULL AND phone = ?))
         LIMIT 1`,
        [crmCompanyId, email, email, phone, phone],
      );
      if (!dupCt?.[0]) {
        const compRows = await this.db.query<any[]>(
          `SELECT team_id FROM crm_companies WHERE id = ? LIMIT 1`,
          [crmCompanyId],
        );
        const contactTeamId = compRows?.[0]?.team_id ? Number(compRows[0].team_id) : null;
        await this.db.execute(
          `INSERT INTO crm_contacts
            (company_id, erp_company_id, full_name, role_tag, email, phone, country, region, team_id, visibility)
           VALUES (?, ?, ?, 'PRIMARY', ?, ?, ?, ?, ?, 'TEAM')`,
          [crmCompanyId, erpCompanyId, name, email, phone, country, region, contactTeamId],
        );
      }
    }

    return { ok: true, action, crmCompanyId, customer_type: targetType };
  }

  async summarizeCompanyEmails(
    user: CrmAuthUser,
    companyId: number,
    rawCount?: number,
  ) {
    if (!Number.isFinite(companyId) || companyId <= 0) {
      throw new BadRequestException('Invalid company ID.');
    }

    const vis = buildCompanyVisibilityWhere(user, 'c', null);
    const compRows = await this.db.query<any[]>(
      `SELECT c.id, c.name, c.country, c.customer_type
       FROM crm_companies c
       WHERE c.id = ? AND ${vis.sql}
       LIMIT 1`,
      [companyId, ...vis.params],
    );
    const company = compRows?.[0];
    if (!company) {
      throw new NotFoundException('Company not found or access denied.');
    }

    const count = Math.max(1, Math.min(50, Math.floor(Number(rawCount) || 5)));

    const recentEmails = await this.db.query<any[]>(
      `SELECT
         e.id,
         e.direction,
         e.from_email,
         e.to_emails,
         e.subject,
         e.body_text,
         e.snippet,
         e.sent_at,
         u.full_name AS rep_name,
         ct.full_name AS contact_name
       FROM crm_emails e
       LEFT JOIN crm_mail_accounts ma ON ma.id = e.mail_account_id
       LEFT JOIN crm_users u ON u.id = ma.user_id
       LEFT JOIN crm_contacts ct ON ct.id = e.contact_id
       WHERE e.company_id = ?
       ORDER BY e.sent_at DESC
       LIMIT ${count}`,
      [companyId],
    );

    if (!recentEmails || recentEmails.length === 0) {
      return {
        company_id: companyId,
        company_name: company.name,
        emails_analyzed: 0,
        inbound_count: 0,
        outbound_count: 0,
        date_range: null,
        summary: null,
        message: 'No synced emails found for this customer yet.',
      };
    }

    const chronological = [...recentEmails].reverse();
    const inboundCount = chronological.filter((e) => e.direction === 'INBOUND').length;
    const outboundCount = chronological.filter((e) => e.direction === 'OUTBOUND').length;

    const apiKey =
      this.config.get<string>('GEMINI_API_KEY') || process.env.GEMINI_API_KEY || '';
    if (!apiKey.trim()) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }
    const model =
      this.config.get<string>('GEMINI_MODEL') ||
      process.env.GEMINI_MODEL ||
      'gemini-3.5-flash-lite';

    const emailTranscript = chronological
      .map((e, idx) => {
        const dirLabel = e.direction === 'INBOUND' ? 'CUSTOMER -> EARTHFOAM' : 'EARTHFOAM -> CUSTOMER';
        const sender =
          e.direction === 'INBOUND'
            ? e.contact_name || e.from_email || 'Customer'
            : e.rep_name || e.from_email || 'Earthfoam Rep';
        const dateStr = e.sent_at ? new Date(e.sent_at).toISOString().slice(0, 16).replace('T', ' ') : 'Unknown date';
        const body = cleanEmailBodyForAi(e.body_text || e.snippet || '');
        return [
          `--- Email ${idx + 1} (${dirLabel}) ---`,
          `Date: ${dateStr}`,
          `From: ${sender} <${e.from_email || ''}>`,
          `Subject: ${e.subject || '(No Subject)'}`,
          `Content:\n${body || '(Empty body)'}`,
        ].join('\n');
      })
      .join('\n\n');

    const prompt = [
      `You are a B2B export sales assistant for Earthfoam (natural latex foam & bedding manufacturer).`,
      `Analyze the last ${chronological.length} email(s) with customer "${company.name}" (${company.country || 'Unknown country'}, Type: ${company.customer_type}).`,
      `Summary stats: ${inboundCount} inbound (from customer), ${outboundCount} outbound (from Earthfoam).`,
      ``,
      `Return ONLY valid JSON matching this exact schema:`,
      `{`,
      `  "overview": "2-3 sentence executive summary of what was discussed across these emails.",`,
      `  "key_points": ["3 to 6 concise, specific bullets covering pricing, specs, quantities, samples, shipping, timelines, or questions/objections."],`,
      `  "reply_status": {`,
      `    "has_customer_reply": boolean,`,
      `    "last_sender": "CUSTOMER" | "EARTHFOAM",`,
      `    "status_label": "Customer Replied — Action Needed" | "Awaiting Customer Reply" | "Active Two-Way Discussion" | "No Customer Reply Yet",`,
      `    "detail": "1 concise sentence explaining who sent the last email and whether the customer responded to Earthfoam."`,
      `  },`,
      `  "sentiment": {`,
      `    "label": "POSITIVE" | "NEUTRAL" | "CAUTIOUS" | "NEGATIVE",`,
      `    "reason": "1 concise sentence explaining the customer's tone, engagement, or buying intent."`,
      `  },`,
      `  "next_steps": ["2 to 4 concrete follow-up actions for the sales rep."],`,
      `  "followup_draft": "Short, natural, professional follow-up email body (no subject line) tailored to the latest context."`,
      `}`,
      ``,
      `EMAILS (oldest to newest):`,
      emailTranscript,
    ].join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

    let rawText = '';
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        console.error('[Gemini Summarize] HTTP error:', resp.status, errBody.slice(0, 400));
        throw new BadRequestException(
          `Gemini AI request failed (${resp.status}). Please try again.`,
        );
      }

      const payload: any = await resp.json();
      rawText =
        payload?.candidates?.[0]?.content?.parts
          ?.map((p: any) => p?.text || '')
          .join('')
          .trim() || '';
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      console.error('[Gemini Summarize] Fetch error:', err?.message || err);
      throw new BadRequestException('Failed to reach Gemini AI service. Please try again.');
    }

    const cleanedJson = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsed: any;
    try {
      parsed = JSON.parse(cleanedJson);
    } catch {
      console.error('[Gemini Summarize] Invalid JSON response:', cleanedJson.slice(0, 300));
      throw new BadRequestException('Gemini AI returned an unexpected response format. Please try again.');
    }

    return {
      company_id: companyId,
      company_name: company.name,
      emails_analyzed: chronological.length,
      inbound_count: inboundCount,
      outbound_count: outboundCount,
      date_range: {
        from: chronological[0].sent_at,
        to: chronological[chronological.length - 1].sent_at,
      },
      model,
      summary: parsed,
    };
  }
}
