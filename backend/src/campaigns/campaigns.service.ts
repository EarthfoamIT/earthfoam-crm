import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DbService } from '../db/db.service';
import { sanitizeRichHtml } from '../common/html.util';
import { CrmAuthUser, buildCompanyVisibilityWhere, splitCsv } from '../common/visibility.util';

@Injectable()
export class CampaignsService {
  constructor(private readonly db: DbService) {}

  async getAudience(user: CrmAuthUser, filters: Record<string, any>) {
    const requestedDiv = filters.division ? Number(filters.division) : null;
    const vis = buildCompanyVisibilityWhere(user, 'c', requestedDiv);

    const clauses = [
      'ct.deleted_at IS NULL',
      "ct.status = 'ACTIVE'",
      'ct.email IS NOT NULL',
      "TRIM(ct.email) <> ''",
      `(ct.company_id IS NULL OR (${vis.sql}))`,
    ];
    const params: any[] = [...vis.params];

    if (user.role !== 'SUPER_ADMIN') {
      clauses.push('ct.erp_company_id = ?');
      params.push(user.erp_company_id ?? 3);
    } else if (requestedDiv === 3 || requestedDiv === 7) {
      clauses.push('ct.erp_company_id = ?');
      params.push(requestedDiv);
    }

    const regions = splitCsv(filters.region);
    if (regions.length > 0) {
      clauses.push(`COALESCE(c.region, ct.region) IN (${regions.map(() => '?').join(',')})`);
      params.push(...regions);
    }

    const countries = splitCsv(filters.country);
    if (countries.length > 0) {
      clauses.push(`COALESCE(c.country, ct.country) IN (${countries.map(() => '?').join(',')})`);
      params.push(...countries);
    }

    const types = splitCsv(filters.customerType);
    if (types.length > 0) {
      clauses.push(`COALESCE(c.customer_type, 'POTENTIAL') IN (${types.map(() => '?').join(',')})`);
      params.push(...types);
    }

    const contactScope = String(filters.contactScope || 'ALL').toUpperCase();
    const roleTags = splitCsv(filters.roleTags);
    if (contactScope === 'ROLES' && roleTags.length > 0) {
      clauses.push(`ct.role_tag IN (${roleTags.map(() => '?').join(',')})`);
      params.push(...roleTags);
    }

    const rows = await this.db.query<any[]>(
      `SELECT
        ct.id AS contact_id,
        ct.full_name,
        ct.title,
        ct.role_tag,
        LOWER(TRIM(ct.email)) AS email,
        ct.do_not_email,
        ct.bounced,
        c.id AS company_id,
        c.name AS company_name,
        COALESCE(c.customer_type, 'POTENTIAL') AS customer_type,
        COALESCE(c.country, ct.country) AS country,
        COALESCE(c.region, ct.region) AS region,
        sp.full_name AS sales_person_name
       FROM crm_contacts ct
       LEFT JOIN crm_companies c ON c.id = ct.company_id AND c.deleted_at IS NULL
       LEFT JOIN crm_users sp ON sp.id = COALESCE(c.sales_person_id, ct.owner_id)
       WHERE ${clauses.join(' AND ')}
       ORDER BY c.name ASC, FIELD(ct.role_tag, 'PRIMARY', 'PURCHASING', 'MARKETING', 'FINANCE', 'LOGISTICS', 'OTHER'), ct.id ASC`,
      params,
    );

    const seenEmails = new Set<string>();
    const seenCompanies = new Set<number>();
    const eligible: any[] = [];
    let excludedCount = 0;

    for (const r of rows) {
      if (r.do_not_email || r.bounced) {
        excludedCount += 1;
        continue;
      }
      if (contactScope === 'PRIMARY_ONLY' && r.company_id) {
        const cid = Number(r.company_id);
        if (seenCompanies.has(cid)) continue;
        seenCompanies.add(cid);
      }
      if (seenEmails.has(r.email)) continue;
      seenEmails.add(r.email);
      eligible.push(r);
    }

    return {
      totalMatched: rows.length,
      eligibleCount: eligible.length,
      excludedCount,
      recipients: eligible,
    };
  }

  async exportExcel(user: CrmAuthUser, filters: Record<string, any>): Promise<Buffer> {
    const { recipients } = await this.getAudience(user, filters);
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('CRM Email List');

    sheet.columns = [
      { header: 'Company Name', key: 'company_name', width: 32 },
      { header: 'Contact Name', key: 'full_name', width: 24 },
      { header: 'Title', key: 'title', width: 22 },
      { header: 'Contact Role', key: 'role_tag', width: 15 },
      { header: 'Email', key: 'email', width: 32 },
      { header: 'Country', key: 'country', width: 16 },
      { header: 'Region', key: 'region', width: 18 },
      { header: 'Customer Type', key: 'customer_type', width: 16 },
      { header: 'Sales Person', key: 'sales_person_name', width: 22 },
    ];

    sheet.getRow(1).font = { bold: true };
    recipients.forEach((r) => sheet.addRow(r));

    const arrayBuffer = await wb.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  async getTemplates(user: CrmAuthUser) {
    const rows =
      user.role === 'SUPER_ADMIN'
        ? await this.db.query<any[]>(`SELECT * FROM crm_email_templates ORDER BY id DESC`)
        : await this.db.query<any[]>(
            `SELECT * FROM crm_email_templates WHERE erp_company_id IS NULL OR erp_company_id = ? ORDER BY id DESC`,
            [user.erp_company_id ?? 3],
          );
    return (rows || []).map((r) => ({
      ...r,
      body_html: sanitizeRichHtml(r.body_html),
    }));
  }

  async createTemplate(user: CrmAuthUser, body: any) {
    const name = String(body?.name || '').trim();
    const subject = String(body?.subject || '').trim();
    const bodyHtml = sanitizeRichHtml(body?.body_html);
    if (!name || !subject || !bodyHtml) {
      throw new BadRequestException('Template name, subject, and body are required.');
    }
    const res = await this.db.execute(
      `INSERT INTO crm_email_templates (name, category, erp_company_id, subject, body_html, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        name,
        body?.category || 'General',
        user.role === 'SUPER_ADMIN' ? (body?.erp_company_id || null) : (user.erp_company_id ?? 3),
        subject,
        bodyHtml,
        user.id,
      ],
    );
    return { id: Number(res.insertId), name };
  }

  async deleteTemplate(user: CrmAuthUser, id: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, erp_company_id, created_by FROM crm_email_templates WHERE id = ? LIMIT 1`,
      [id],
    );
    const tpl = rows?.[0];
    if (!tpl) throw new BadRequestException('Template not found.');
    if (user.role !== 'SUPER_ADMIN') {
      const callerDiv = Number(user.erp_company_id ?? 3);
      if (tpl.erp_company_id == null && Number(tpl.created_by) !== Number(user.id)) {
        throw new ForbiddenException('Only Super Admins can delete global templates.');
      }
      if (tpl.erp_company_id != null && Number(tpl.erp_company_id) !== callerDiv) {
        throw new ForbiddenException('Cannot delete templates from another division.');
      }
    }
    await this.db.execute(`DELETE FROM crm_email_templates WHERE id = ?`, [id]);
    return { ok: true };
  }

  listCampaigns(user: CrmAuthUser, division?: number | null) {
    const clauses: string[] = [];
    const params: any[] = [];
    if (user.role !== 'SUPER_ADMIN') {
      clauses.push(`u.erp_company_id = ?`);
      params.push(Number(user.erp_company_id ?? 3));
    } else if (division === 3 || division === 7) {
      clauses.push(`u.erp_company_id = ?`);
      params.push(division);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.query(
      `SELECT c.*, u.full_name AS created_by_name
       FROM crm_campaigns c
       LEFT JOIN crm_users u ON u.id = c.created_by
       ${whereSql}
       ORDER BY c.created_at DESC LIMIT 50`,
      params,
    );
  }

  async sendCampaign(user: CrmAuthUser, body: any) {
    const name = String(body?.name || body?.subject || 'CRM Campaign').trim();
    const subject = String(body?.subject || '').trim();
    const bodyHtml = sanitizeRichHtml(body?.body_html);
    if (!subject || !bodyHtml) {
      throw new BadRequestException('Subject and email body are required.');
    }

    const { recipients } = await this.getAudience(user, body || {});
    if (recipients.length === 0) {
      throw new BadRequestException('No eligible recipients matched the current filters.');
    }

    const campRes = await this.db.execute(
      `INSERT INTO crm_campaigns
        (template_id, name, subject, body_html, reply_to_email, filter_region, filter_country, filter_customer_type,
         status, total_recipients, sent_count, created_by, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SENT', ?, ?, ?, NOW())`,
      [
        body?.template_id ? Number(body.template_id) : null,
        name,
        subject,
        bodyHtml,
        user.email,
        body?.region || null,
        body?.country || null,
        body?.customerType || null,
        recipients.length,
        recipients.length,
        user.id,
      ],
    );
    const campaignId = Number(campRes.insertId);

    const loggedCompanies = new Set<number>();
    for (const r of recipients) {
      await this.db.execute(
        `INSERT INTO crm_campaign_recipients (campaign_id, contact_id, company_id, email, status, sent_at)
         VALUES (?, ?, ?, ?, 'SENT', NOW())`,
        [campaignId, r.contact_id, r.company_id || null, r.email],
      );
      if (r.company_id && !loggedCompanies.has(Number(r.company_id))) {
        loggedCompanies.add(Number(r.company_id));
        await this.db.execute(
          `INSERT INTO crm_activities (company_id, contact_id, activity_type, subject, body, created_by)
           VALUES (?, ?, 'CAMPAIGN', ?, ?, ?)`,
          [
            r.company_id,
            r.contact_id,
            `Campaign: ${subject}`,
            `Logged manual BCC campaign (${r.email})`,
            user.id,
          ],
        );
      }
    }

    return { id: campaignId, sent_count: recipients.length, status: 'SENT' };
  }
}
