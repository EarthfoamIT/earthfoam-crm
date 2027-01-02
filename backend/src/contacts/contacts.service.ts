import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service';
import {
  CrmAuthUser,
  buildCompanyVisibilityWhere,
  emailPrivacySql,
  sanitizeHttpUrl,
  splitCsv,
} from '../common/visibility.util';
import { logSecurityEvent } from '../common/security.util';

function parseStrictHttpUrl(raw: unknown, label: string): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const parsed = sanitizeHttpUrl(s);
  if (!parsed) {
    throw new BadRequestException(`${label} must be a valid http(s) URL.`);
  }
  return parsed;
}

function levenshteinDist(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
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

@Injectable()
export class ContactsService {
  constructor(private readonly db: DbService) {}

  async list(user: CrmAuthUser, query: Record<string, string>) {
    const requestedDiv = query.division ? Number(query.division) : null;
    const vis = buildCompanyVisibilityWhere(user, 'c', requestedDiv);

    const clauses: string[] = ['ct.deleted_at IS NULL'];
    const params: any[] = [];

    if (user.role !== 'SUPER_ADMIN') {
      const div = user.erp_company_id ?? 3;
      clauses.push(`ct.erp_company_id = ?`);
      params.push(div);
    } else if (requestedDiv === 3 || requestedDiv === 7) {
      clauses.push(`ct.erp_company_id = ?`);
      params.push(requestedDiv);
    }

    // Contacts either belong to a visible company OR are standalone exhibition leads visible to owner/team/manager
    clauses.push(`(ct.company_id IS NULL OR (${vis.sql}))`);
    params.push(...vis.params);

    if (query.search) {
      const q = `%${query.search.trim()}%`;
      clauses.push(
        `(ct.full_name LIKE ? OR ct.email LIKE ? OR ct.phone LIKE ? OR ct.whatsapp_number LIKE ? OR ct.title LIKE ? OR c.name LIKE ? OR sp.full_name LIKE ? OR ah.full_name LIKE ?)`,
      );
      params.push(q, q, q, q, q, q, q, q);
    }

    if (query.salesPersonId) {
      clauses.push(`c.sales_person_id = ?`);
      params.push(Number(query.salesPersonId));
    }

    if (query.accountHolderId) {
      clauses.push(`c.account_holder_id = ?`);
      params.push(Number(query.accountHolderId));
    }

    const countries = splitCsv(query.country);
    if (countries.length > 0) {
      clauses.push(`COALESCE(c.country, ct.country) IN (${countries.map(() => '?').join(',')})`);
      params.push(...countries);
    }

    const regions = splitCsv(query.region);
    if (regions.length > 0) {
      clauses.push(`COALESCE(c.region, ct.region) IN (${regions.map(() => '?').join(',')})`);
      params.push(...regions);
    }

    const types = splitCsv(query.customerType);
    if (types.length > 0) {
      clauses.push(`COALESCE(c.customer_type, 'POTENTIAL') IN (${types.map(() => '?').join(',')})`);
      params.push(...types);
    }

    const rows = await this.db.query<any[]>(
      `SELECT
        ct.*,
        c.name AS company_name,
        c.sales_person_id AS sales_person_id,
        sp.full_name AS sales_person_name,
        c.account_holder_id AS account_holder_id,
        ah.full_name AS account_holder_name,
        COALESCE(c.customer_type, 'POTENTIAL') AS customer_type,
        COALESCE(c.country, ct.country) AS effective_country,
        COALESCE(c.region, ct.region) AS effective_region,
        u.full_name AS owner_name,
        NULLIF(GREATEST(
          COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.contact_id = ct.id AND ${emailPrivacySql(user, 'e')}), '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.contact_id = ct.id), '1970-01-01 00:00:00')
        ), '1970-01-01 00:00:00') AS last_interacted_at,
        ((SELECT COUNT(*) FROM crm_emails e WHERE e.contact_id = ct.id AND ${emailPrivacySql(user, 'e')}) +
         (SELECT COUNT(*) FROM crm_activities a WHERE a.contact_id = ct.id)) AS interaction_count,
        ((SELECT COUNT(DISTINCT DATE(e.sent_at)) FROM crm_emails e WHERE e.contact_id = ct.id AND ${emailPrivacySql(user, 'e')}) +
         (SELECT COUNT(DISTINCT DATE(a.created_at)) FROM crm_activities a WHERE a.contact_id = ct.id
          AND NOT EXISTS (SELECT 1 FROM crm_emails e2 WHERE e2.contact_id = ct.id AND ${emailPrivacySql(user, 'e2')} AND DATE(e2.sent_at) = DATE(a.created_at)))) AS interactive_days
       FROM crm_contacts ct
       LEFT JOIN crm_companies c ON c.id = ct.company_id AND c.deleted_at IS NULL
       LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
       LEFT JOIN crm_users ah ON ah.id = c.account_holder_id
       LEFT JOIN crm_users u ON u.id = ct.owner_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY ct.updated_at DESC, ct.id DESC
       LIMIT 5000`,
      params,
    );

    const nowMs = Date.now();
    return rows.map((r) => ({
      ...r,
      inactive_days: r.last_interacted_at
        ? Math.max(0, Math.floor((nowMs - new Date(r.last_interacted_at).getTime()) / 86_400_000))
        : null,
    }));
  }

  async checkDuplicate(
    user: CrmAuthUser,
    rawName: string,
    rawEmail: string,
    divisionInput?: number,
  ) {
    const cleanName = String(rawName || '').trim().toLowerCase();
    const cleanEmail = String(rawEmail || '').trim().toLowerCase();
    if (cleanName.length < 3 && cleanEmail.length < 4) return [];

    const divFilter =
      user.role === 'SUPER_ADMIN'
        ? divisionInput === 3 || divisionInput === 7
          ? divisionInput
          : null
        : (user.erp_company_id ?? 3);

    const vis = buildCompanyVisibilityWhere(user, 'c', divFilter);
    const standaloneVisSql =
      user.role === 'SUPER_ADMIN'
        ? '1=1'
        : user.role === 'REP'
          ? `ct.erp_company_id = ${Number(user.erp_company_id ?? 3)} AND ct.owner_id = ${Number(user.id)}`
          : `ct.erp_company_id = ${Number(user.erp_company_id ?? 3)}`;

    const rows = await this.db.query<any[]>(
      `SELECT ct.id, ct.full_name, ct.email, ct.title, ct.company_id, ct.country,
              c.name AS company_name,
              CASE
                WHEN ct.company_id IS NOT NULL THEN (${vis.sql})
                ELSE (${standaloneVisSql})
              END AS is_visible
       FROM crm_contacts ct
       LEFT JOIN crm_companies c ON c.id = ct.company_id AND c.deleted_at IS NULL
       WHERE ct.deleted_at IS NULL ${divFilter ? 'AND ct.erp_company_id = ?' : ''}`,
      divFilter ? [...vis.params, divFilter] : vis.params,
    );

    const normInput = cleanName.replace(/[^a-z0-9]/g, '');
    const inputWords = cleanName.split(/\s+/).filter((w) => w.length >= 2);
    const matches: any[] = [];

    for (const r of rows || []) {
      const isVisible = Number(r.is_visible) === 1;
      const rowEmail = String(r.email || '').trim().toLowerCase();
      if (cleanEmail && rowEmail && rowEmail === cleanEmail) {
        matches.push(
          isVisible
            ? {
                id: Number(r.id),
                full_name: r.full_name,
                email: r.email,
                title: r.title,
                company_id: r.company_id ? Number(r.company_id) : null,
                company_name: r.company_name || null,
                country: r.country || null,
                similarity: 100,
                confidence: 'HIGH',
                match_reason: 'Exact email match',
                restricted: false,
              }
            : {
                id: null,
                full_name: 'Existing contact (another team)',
                email: null,
                title: null,
                company_id: null,
                company_name: null,
                country: null,
                similarity: 100,
                confidence: 'HIGH',
                match_reason: 'Exact email match',
                restricted: true,
              },
        );
        continue;
      }

      if (normInput.length < 3) continue;
      const rowName = String(r.full_name || '').trim().toLowerCase();
      const targetNorm = rowName.replace(/[^a-z0-9]/g, '');
      if (!targetNorm) continue;

      const maxLen = Math.max(normInput.length, targetNorm.length);
      const levScore = Math.round((1 - levenshteinDist(normInput, targetNorm) / maxLen) * 100);

      let substrScore = 0;
      if (
        normInput.length >= 4 &&
        (targetNorm.includes(normInput) || normInput.includes(targetNorm))
      ) {
        substrScore = Math.min(
          94,
          Math.round(78 + (Math.min(normInput.length, targetNorm.length) / maxLen) * 16),
        );
      }

      let wordScore = 0;
      if (inputWords.length > 0) {
        const targetWords = new Set(rowName.split(/\s+/).filter((w) => w.length >= 2));
        const shared = inputWords.filter((w) => targetWords.has(w)).length;
        const union = new Set([...inputWords, ...targetWords]).size;
        if (shared > 0 && union > 0) {
          wordScore = Math.round((shared / union) * 90);
        }
      }

      const similarity = Math.max(levScore, substrScore, wordScore);
      if (similarity >= 70) {
        const confidence = similarity >= 90 ? 'HIGH' : similarity >= 80 ? 'MEDIUM' : 'LOW';
        matches.push(
          isVisible
            ? {
                id: Number(r.id),
                full_name: r.full_name,
                email: r.email,
                title: r.title,
                company_id: r.company_id ? Number(r.company_id) : null,
                company_name: r.company_name || null,
                country: r.country || null,
                similarity,
                confidence,
                match_reason: 'Similar name',
                restricted: false,
              }
            : {
                id: null,
                full_name: 'Existing contact (another team)',
                email: null,
                title: null,
                company_id: null,
                company_name: null,
                country: null,
                similarity,
                confidence,
                match_reason: 'Similar name',
                restricted: true,
              },
        );
      }
    }

    return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 6);
  }

  async create(user: CrmAuthUser, body: any) {
    const fullName = String(body?.full_name || '').trim();
    if (!fullName) throw new BadRequestException('Full name is required.');

    const companyId = body?.company_id ? Number(body.company_id) : null;
    const email = body?.email ? String(body.email).trim().toLowerCase() : null;
    const phone = body?.phone ? String(body.phone).trim() : null;
    const whatsappNumber = body?.whatsapp_number ? String(body.whatsapp_number).trim() : null;
    const linkedin = parseStrictHttpUrl(body?.linkedin, 'LinkedIn');

    if (!email && !phone && !whatsappNumber) {
      throw new BadRequestException('Either an email address, phone number, or WhatsApp number is required.');
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Invalid email format.');
    }

    const erpCompanyId =
      user.role === 'SUPER_ADMIN'
        ? Number(body?.erp_company_id || 3)
        : (user.erp_company_id ?? 3);

    await this.assertUniqueContactEmailAcrossCompanies(email, companyId);

    let country = body?.country ? String(body.country).trim() : null;
    let region = body?.region ? String(body.region).trim() : null;
    if (country && !region) {
      const geo = await this.db.query<any[]>(
        `SELECT country, region FROM crm_countries WHERE LOWER(country) = LOWER(?) LIMIT 1`,
        [country],
      );
      if (geo?.[0]) {
        country = geo[0].country;
        region = geo[0].region;
      }
    }

    const res = await this.db.execute(
      `INSERT INTO crm_contacts
        (company_id, erp_company_id, full_name, title, role_tag, email, phone, whatsapp_number, linkedin, country, region, lead_source,
         owner_id, team_id, visibility, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        companyId,
        erpCompanyId,
        fullName,
        body?.title || null,
        body?.role_tag || 'OTHER',
        email,
        phone,
        whatsappNumber,
        linkedin,
        country,
        region,
        body?.lead_source || null,
        body?.owner_id ? Number(body.owner_id) : user.id,
        body?.team_id ? Number(body.team_id) : user.teamIds[0] || null,
        body?.visibility || 'TEAM',
        body?.notes || null,
      ],
    );

    return { id: Number(res.insertId), full_name: fullName, company_id: companyId };
  }

  private async assertUniqueContactEmailAcrossCompanies(
    email: string | null | undefined,
    _companyId: number | null,
    excludeContactId?: number,
  ) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return;
    const params: any[] = [cleanEmail];
    let excludeSql = '';
    if (excludeContactId) {
      excludeSql = 'AND ct.id <> ?';
      params.push(excludeContactId);
    }
    const rows = await this.db.query<any[]>(
      `SELECT ct.id, ct.company_id
       FROM crm_contacts ct
       WHERE ct.deleted_at IS NULL AND LOWER(TRIM(ct.email)) = ? ${excludeSql}
       LIMIT 1`,
      params,
    );
    const conflict = rows?.[0];
    if (!conflict) return;
    throw new BadRequestException(
      conflict.company_id == null
        ? `Email "${cleanEmail}" is already registered as an unattached lead. Edit that contact to attach it to a company.`
        : `Email "${cleanEmail}" is already registered in the CRM.`,
    );
  }

  private async assertContactAccess(user: CrmAuthUser, contactId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, company_id, erp_company_id, owner_id, email
       FROM crm_contacts
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [contactId],
    );
    const ct = rows?.[0];
    if (!ct) throw new BadRequestException('Contact not found.');

    if (user.role !== 'SUPER_ADMIN') {
      if (Number(ct.erp_company_id) !== Number(user.erp_company_id ?? 3)) {
        throw new ForbiddenException('Cannot access contacts in another division.');
      }
    }

    if (ct.company_id) {
      const compVis = buildCompanyVisibilityWhere(user, 'c', null);
      const compRows = await this.db.query<any[]>(
        `SELECT c.id FROM crm_companies c WHERE c.id = ? AND ${compVis.sql} LIMIT 1`,
        [Number(ct.company_id), ...compVis.params],
      );
      if (!compRows?.[0]) {
        throw new ForbiddenException('You do not have access to this contact’s company.');
      }
    } else if (user.role === 'REP' && Number(ct.owner_id) !== Number(user.id)) {
      throw new ForbiddenException('You do not have access to this contact.');
    }
    return ct;
  }

  async update(user: CrmAuthUser, id: number, body: any) {
    const current = await this.assertContactAccess(user, id);

    if (body.company_id !== undefined && body.company_id) {
      const compVis = buildCompanyVisibilityWhere(user, 'c', null);
      const targetComp = await this.db.query<any[]>(
        `SELECT c.id FROM crm_companies c WHERE c.id = ? AND ${compVis.sql} LIMIT 1`,
        [Number(body.company_id), ...compVis.params],
      );
      if (!targetComp?.[0]) {
        throw new ForbiddenException('You do not have access to the target company.');
      }
    }

    const nextEmail =
      body.email !== undefined
        ? body.email
          ? String(body.email).trim().toLowerCase()
          : null
        : current.email;
    const nextCompanyId =
      body.company_id !== undefined
        ? body.company_id
          ? Number(body.company_id)
          : null
        : current.company_id
          ? Number(current.company_id)
          : null;
    const prevEmail = String(current.email || '').trim().toLowerCase();
    const nextEmailNorm = String(nextEmail || '').trim().toLowerCase();
    const prevCompanyId = current.company_id ? Number(current.company_id) : null;
    if (nextEmailNorm && (nextEmailNorm !== prevEmail || nextCompanyId !== prevCompanyId)) {
      await this.assertUniqueContactEmailAcrossCompanies(nextEmail, nextCompanyId, id);
    }

    const nextPhone =
      body.phone !== undefined ? (body.phone ? String(body.phone).trim() : null) : current.phone;
    const nextWhatsapp =
      body.whatsapp_number !== undefined
        ? body.whatsapp_number
          ? String(body.whatsapp_number).trim()
          : null
        : current.whatsapp_number;
    if (!nextEmailNorm && !String(nextPhone || '').trim() && !String(nextWhatsapp || '').trim()) {
      throw new BadRequestException(
        'A contact must have at least an email address, phone number, or WhatsApp number.',
      );
    }

    const fields: string[] = [];
    const params: any[] = [];

    if (body.full_name !== undefined) {
      const fn = String(body.full_name || '').trim();
      if (!fn) throw new BadRequestException('Full name cannot be empty.');
      fields.push('full_name = ?');
      params.push(fn);
    }
    if (body.email !== undefined) {
      const email = body.email ? String(body.email).trim().toLowerCase() : null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new BadRequestException('Invalid email format.');
      }
      fields.push('email = ?');
      params.push(email);
    }
    for (const col of ['title', 'role_tag', 'phone', 'whatsapp_number', 'country', 'region', 'lead_source', 'status', 'notes']) {
      if (body[col] !== undefined) {
        fields.push(`${col} = ?`);
        params.push(body[col] === '' ? null : body[col]);
      }
    }
    if (body.linkedin !== undefined) {
      fields.push('linkedin = ?');
      params.push(parseStrictHttpUrl(body.linkedin, 'LinkedIn'));
    }
    for (const fk of ['company_id', 'owner_id']) {
      if (body[fk] !== undefined) {
        fields.push(`${fk} = ?`);
        params.push(body[fk] ? Number(body[fk]) : null);
      }
    }
    for (const flag of ['do_not_email', 'bounced']) {
      if (body[flag] !== undefined) {
        fields.push(`${flag} = ?`);
        params.push(body[flag] ? 1 : 0);
      }
    }

    if (fields.length > 0) {
      params.push(id);
      await this.db.execute(`UPDATE crm_contacts SET ${fields.join(', ')} WHERE id = ?`, params);
      await logSecurityEvent(this.db, {
        eventType: 'CONTACT_UPDATED',
        severity: 'INFO',
        actorUserId: user.id,
        actorEmail: user.email,
        targetType: 'CONTACT',
        targetId: id,
        targetLabel: current.email || `#${id}`,
      });
    }
    const [updated] = await this.db.query<any[]>(`SELECT * FROM crm_contacts WHERE id = ?`, [id]);
    return updated;
  }

  async softDelete(user: CrmAuthUser, id: number) {
    const contact = await this.assertContactAccess(user, id);
    await this.db.execute(`UPDATE crm_contacts SET deleted_at = NOW() WHERE id = ?`, [id]);
    await logSecurityEvent(this.db, {
      eventType: 'CONTACT_DELETED',
      severity: 'WARNING',
      actorUserId: user.id,
      actorEmail: user.email,
      targetType: 'CONTACT',
      targetId: id,
      targetLabel: contact?.email || `#${id}`,
    });
    return { ok: true, id };
  }
}
