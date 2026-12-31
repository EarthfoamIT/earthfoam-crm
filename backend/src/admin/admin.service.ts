import { BadRequestException, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { DbService } from '../db/db.service';
import {
  CrmAuthUser,
  buildCompanyVisibilityWhere,
  buildOpportunityVisibilityWhere,
  parseUserPermissions,
  splitCsv,
} from '../common/visibility.util';

@Injectable()
export class AdminService {
  private aiBriefTableReady = false;

  constructor(private readonly db: DbService) {}

  getCountries() {
    return this.db.query(`SELECT * FROM crm_countries ORDER BY region ASC, country ASC`);
  }

  getStages(user: CrmAuthUser, division?: number | null) {
    if (user.role === 'SUPER_ADMIN' && (division === 3 || division === 7)) {
      return this.db.query(
        `SELECT * FROM crm_pipeline_stages WHERE erp_company_id = ? ORDER BY sort_order ASC`,
        [division],
      );
    }
    const div = user.erp_company_id ?? 3;
    return this.db.query(
      `SELECT * FROM crm_pipeline_stages WHERE erp_company_id = ? ORDER BY sort_order ASC`,
      [div],
    );
  }

  getTeams(user: CrmAuthUser) {
    if (user.role === 'SUPER_ADMIN') {
      return this.db.query(
        `SELECT t.*, (SELECT COUNT(*) FROM crm_team_members tm WHERE tm.team_id = t.id) AS member_count
         FROM crm_teams t WHERE t.is_active = 1 ORDER BY t.erp_company_id ASC, t.name ASC`,
      );
    }
    return this.db.query(
      `SELECT t.*, (SELECT COUNT(*) FROM crm_team_members tm WHERE tm.team_id = t.id) AS member_count
       FROM crm_teams t WHERE t.is_active = 1 AND t.erp_company_id = ? ORDER BY t.name ASC`,
      [user.erp_company_id ?? 3],
    );
  }

  async createTeam(body: { name: string; erp_company_id: number; region?: string }) {
    const name = String(body?.name || '').trim();
    if (!name) throw new BadRequestException('Team name is required.');
    const res = await this.db.execute(
      `INSERT INTO crm_teams (name, erp_company_id, region) VALUES (?, ?, ?)`,
      [name, Number(body?.erp_company_id || 3), body?.region || null],
    );
    return { id: Number(res.insertId), name };
  }

  async updateTeam(id: number, body: { name?: string; erp_company_id?: number; region?: string }) {
    const fields: string[] = [];
    const params: any[] = [];
    if (body.name !== undefined) {
      const n = String(body.name || '').trim();
      if (!n) throw new BadRequestException('Team name cannot be empty.');
      fields.push('name = ?');
      params.push(n);
    }
    if (body.erp_company_id !== undefined) {
      fields.push('erp_company_id = ?');
      params.push(Number(body.erp_company_id));
    }
    if (body.region !== undefined) {
      fields.push('region = ?');
      params.push(body.region || null);
    }
    if (fields.length > 0) {
      params.push(id);
      await this.db.execute(`UPDATE crm_teams SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    return { ok: true, id };
  }

  async softDeleteTeam(id: number) {
    await this.db.execute(`UPDATE crm_teams SET is_active = 0 WHERE id = ?`, [id]);
    return { ok: true, id };
  }

  getTeamMembers(teamId: number) {
    return this.db.query(
      `SELECT u.id, u.full_name, u.email, u.role, tm.team_role
       FROM crm_team_members tm
       INNER JOIN crm_users u ON u.id = tm.user_id
       WHERE tm.team_id = ? AND u.is_active = 1
       ORDER BY u.full_name ASC`,
      [teamId],
    );
  }

  async addTeamMember(teamId: number, userId: number, teamRole: 'LEAD' | 'MEMBER' = 'MEMBER') {
    await this.db.execute(
      `INSERT INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE team_role = VALUES(team_role)`,
      [teamId, userId, teamRole],
    );
    return { ok: true };
  }

  async removeTeamMember(teamId: number, userId: number) {
    await this.db.execute(`DELETE FROM crm_team_members WHERE team_id = ? AND user_id = ?`, [
      teamId,
      userId,
    ]);
    return { ok: true };
  }

  async getUsers(user: CrmAuthUser) {
    const where =
      user.role === 'SUPER_ADMIN'
        ? ''
        : `WHERE u.erp_company_id = ${Number(user.erp_company_id ?? 3)}`;
    const rows = await this.db.query<any[]>(
      `SELECT u.id, u.email, u.full_name, u.role, u.erp_company_id, u.erp_user_id, u.auth_provider,
              u.managed_regions, u.managed_countries, u.permissions_json, u.is_active, u.last_login_at,
              GROUP_CONCAT(t.id ORDER BY t.name SEPARATOR ',') AS team_ids,
              GROUP_CONCAT(t.name ORDER BY t.name SEPARATOR ', ') AS team_names
       FROM crm_users u
       LEFT JOIN crm_team_members tm ON tm.user_id = u.id
       LEFT JOIN crm_teams t ON t.id = tm.team_id AND t.is_active = 1
       ${where}
       GROUP BY u.id
       ORDER BY u.full_name ASC`,
    );
    return rows.map((r) => ({
      ...r,
      permissions: parseUserPermissions(r.role, r.permissions_json),
    }));
  }

  async inviteUser(body: any) {
    const email = String(body?.email || '').trim().toLowerCase();
    const fullName = String(body?.full_name || '').trim();
    if (!email || !fullName) throw new BadRequestException('Email and full name are required.');

    const role = body?.role || 'REP';
    const erpCompanyId =
      role === 'SUPER_ADMIN' && (body?.erp_company_id === null || body?.erp_company_id === '')
        ? null
        : Number(body?.erp_company_id || 3);

    const authProvider =
      body?.auth_provider || (email.endsWith('@earthfoam.com') ? 'GOOGLE' : 'PASSWORD');
    const passwordHash = body?.password ? await bcrypt.hash(String(body.password), 10) : null;
    const permissionsJson =
      role !== 'SUPER_ADMIN' && role !== 'DIVISION_ADMIN' && body?.permissions
        ? JSON.stringify(parseUserPermissions(role, JSON.stringify(body.permissions)))
        : null;

    const res = await this.db.execute(
      `INSERT INTO crm_users
        (email, full_name, role, erp_company_id, erp_user_id, auth_provider, password_hash, managed_regions, managed_countries, permissions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        email,
        fullName,
        role,
        erpCompanyId,
        body?.erp_user_id ? Number(body.erp_user_id) : null,
        authProvider,
        passwordHash,
        body?.managed_regions || null,
        body?.managed_countries || null,
        permissionsJson,
      ],
    );
    const userId = Number(res.insertId);
    const teamIds: number[] = Array.isArray(body?.team_ids) ? body.team_ids : [];
    for (const tid of teamIds) {
      await this.db.execute(
        `INSERT IGNORE INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, ?)`,
        [Number(tid), userId, role === 'MANAGER' ? 'LEAD' : 'MEMBER'],
      );
    }
    return { id: userId, email, full_name: fullName };
  }

  async updateUser(id: number, body: any) {
    const fields: string[] = [];
    const params: any[] = [];
    if (body.email !== undefined) {
      const nextEmail = String(body.email || '').trim().toLowerCase();
      if (!nextEmail || !nextEmail.includes('@')) {
        throw new BadRequestException('Valid email address is required.');
      }
      const dup = await this.db.query<any[]>(
        `SELECT id FROM crm_users WHERE LOWER(email) = ? AND id <> ? LIMIT 1`,
        [nextEmail, id],
      );
      if (dup?.[0]) {
        throw new BadRequestException('Another user already uses this email address.');
      }
      fields.push('email = ?');
      params.push(nextEmail);
    }
    if (body.new_password !== undefined && String(body.new_password).trim() !== '') {
      const rawPwd = String(body.new_password).trim();
      if (rawPwd.length < 6) {
        throw new BadRequestException('New password must be at least 6 characters.');
      }
      const hash = await bcrypt.hash(rawPwd, 10);
      fields.push('password_hash = ?');
      params.push(hash);
    }
    for (const col of ['full_name', 'role', 'auth_provider', 'managed_regions', 'managed_countries']) {
      if (body[col] !== undefined) {
        fields.push(`${col} = ?`);
        params.push(body[col] === '' ? null : body[col]);
      }
    }
    if (body.erp_company_id !== undefined) {
      fields.push('erp_company_id = ?');
      params.push(body.erp_company_id === null || body.erp_company_id === '' ? null : Number(body.erp_company_id));
    }
    if (body.is_active !== undefined) {
      fields.push('is_active = ?');
      params.push(body.is_active ? 1 : 0);
    }
    if (body.permissions !== undefined) {
      const effectiveRole = body.role || 'REP';
      fields.push('permissions_json = ?');
      params.push(
        effectiveRole === 'SUPER_ADMIN' || effectiveRole === 'DIVISION_ADMIN'
          ? null
          : JSON.stringify(parseUserPermissions(effectiveRole, JSON.stringify(body.permissions))),
      );
    }
    if (fields.length > 0) {
      params.push(id);
      await this.db.execute(`UPDATE crm_users SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    if (Array.isArray(body.team_ids)) {
      await this.db.execute(`DELETE FROM crm_team_members WHERE user_id = ?`, [id]);
      const memberRole = body.role === 'MANAGER' ? 'LEAD' : 'MEMBER';
      for (const tid of body.team_ids) {
        await this.db.execute(
          `INSERT IGNORE INTO crm_team_members (team_id, user_id, team_role) VALUES (?, ?, ?)`,
          [Number(tid), id, memberRole],
        );
      }
    }
    return { ok: true, id };
  }

  async getUserAccessibleCompanies(targetUserId: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, email, full_name, role, erp_company_id, erp_user_id, managed_regions, managed_countries, permissions_json
       FROM crm_users WHERE id = ? LIMIT 1`,
      [targetUserId],
    );
    const u = rows?.[0];
    if (!u) throw new BadRequestException('User not found.');

    const teamRows = await this.db.query<any[]>(
      `SELECT t.id, t.name FROM crm_team_members tm
       INNER JOIN crm_teams t ON t.id = tm.team_id AND t.is_active = 1
       WHERE tm.user_id = ?`,
      [targetUserId],
    );
    const teamIds = teamRows.map((t) => Number(t.id));
    const teamNameMap = new Map(teamRows.map((t) => [Number(t.id), String(t.name)]));
    const managedRegions = splitCsv(u.managed_regions);
    const managedCountries = splitCsv(u.managed_countries);

    const authUser: CrmAuthUser = {
      id: Number(u.id),
      email: u.email,
      full_name: u.full_name,
      role: u.role,
      erp_company_id: u.erp_company_id !== null ? Number(u.erp_company_id) : null,
      erp_user_id: u.erp_user_id !== null ? Number(u.erp_user_id) : null,
      managed_regions: u.managed_regions,
      managed_countries: u.managed_countries,
      teamIds,
      permissions: parseUserPermissions(u.role, u.permissions_json),
    };

    const vis = buildCompanyVisibilityWhere(authUser, 'c', null);
    const companies = await this.db.query<any[]>(
      `SELECT c.id, c.name, c.country, c.region, c.customer_type, c.erp_company_id,
              c.visibility, c.created_by, c.sales_person_id, c.account_holder_id, c.team_id,
              t.name AS team_name
       FROM crm_companies c
       LEFT JOIN crm_teams t ON t.id = c.team_id
       WHERE ${vis.sql}
       ORDER BY c.name ASC
       LIMIT 2000`,
      vis.params,
    );

    const accessRows =
      companies.length > 0
        ? await this.db.query<any[]>(
            `SELECT company_id, team_id, user_id FROM crm_company_access
             WHERE company_id IN (${companies.map(() => '?').join(',')})`,
            companies.map((c) => Number(c.id)),
          )
        : [];

    const accessMap = new Map<number, any[]>();
    for (const a of accessRows) {
      const cid = Number(a.company_id);
      if (!accessMap.has(cid)) accessMap.set(cid, []);
      accessMap.get(cid)!.push(a);
    }

    const enriched = companies.map((c) => {
      const reasons: string[] = [];
      if (authUser.role === 'SUPER_ADMIN') reasons.push('Super Admin');
      else if (authUser.role === 'DIVISION_ADMIN') {
        reasons.push(
          authUser.erp_company_id === 7 ? 'Division Admin (Retail)' : 'Division Admin (Export)',
        );
      } else {
        if (c.visibility === 'ALL') reasons.push('Everyone');
        if (Number(c.sales_person_id) === authUser.id) reasons.push('Sales Person');
        if (Number(c.account_holder_id) === authUser.id) reasons.push('Account Holder');
        if (Number(c.created_by) === authUser.id) reasons.push('Creator');
        if (c.team_id && teamIds.includes(Number(c.team_id))) {
          reasons.push(`Team: ${c.team_name || teamNameMap.get(Number(c.team_id)) || c.team_id}`);
        }
        for (const a of accessMap.get(Number(c.id)) || []) {
          if (Number(a.user_id) === authUser.id) reasons.push('Individual Share');
          if (a.team_id && teamIds.includes(Number(a.team_id))) {
            reasons.push(`Shared Team: ${teamNameMap.get(Number(a.team_id)) || a.team_id}`);
          }
        }
        if (c.region && managedRegions.includes(c.region)) {
          reasons.push(`Managed Region (${c.region})`);
        }
        if (c.country && managedCountries.includes(c.country)) {
          reasons.push(`Managed Country (${c.country})`);
        }
      }
      return {
        id: Number(c.id),
        name: c.name,
        country: c.country,
        region: c.region,
        customer_type: c.customer_type,
        erp_company_id: Number(c.erp_company_id),
        access_reasons: Array.from(new Set(reasons)),
      };
    });

    return {
      user: {
        id: Number(u.id),
        full_name: u.full_name,
        email: u.email,
        role: u.role,
        erp_company_id: authUser.erp_company_id,
        teams: teamRows,
        managed_regions: managedRegions,
        managed_countries: managedCountries,
      },
      total_accessible: enriched.length,
      companies: enriched,
    };
  }

  async globalSearch(user: CrmAuthUser, rawQuery: string) {
    const q = String(rawQuery || '').trim();
    if (!q) return { companies: [], contacts: [], opportunities: [], emails: [], places: [] };
    const like = `%${q}%`;
    const compVis = buildCompanyVisibilityWhere(user, 'c', null);
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', null);

    const [companies, contacts, opportunities, emails, countries, regions] = await Promise.all([
      this.db.query(
        `SELECT c.id, c.name, c.city, c.country, c.region, c.customer_type, c.erp_customer_code
         FROM crm_companies c
         WHERE ${compVis.sql}
           AND (c.name LIKE ? OR c.city LIKE ? OR c.country LIKE ? OR c.region LIKE ? OR c.erp_customer_code LIKE ? OR c.email_domains LIKE ?)
         ORDER BY c.name ASC LIMIT 6`,
        [...compVis.params, like, like, like, like, like, like],
      ),
      this.db.query(
        `SELECT ct.id, ct.full_name, ct.email, ct.phone, ct.company_id, c.name AS company_name
         FROM crm_contacts ct
         LEFT JOIN crm_companies c ON c.id = ct.company_id AND c.deleted_at IS NULL
         WHERE ct.deleted_at IS NULL AND (ct.company_id IS NULL OR (${compVis.sql}))
           AND (ct.full_name LIKE ? OR ct.email LIKE ? OR ct.phone LIKE ?)
         ORDER BY ct.full_name ASC LIMIT 6`,
        [...compVis.params, like, like, like],
      ),
      this.db.query(
        `SELECT o.id, o.title, o.amount, o.currency, o.amount_usd, o.win_probability, c.name AS company_name, s.stage_name
         FROM crm_opportunities o
         LEFT JOIN crm_companies c ON c.id = o.company_id
         LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
         WHERE ${oppVis.sql} AND (o.title LIKE ? OR c.name LIKE ? OR s.stage_name LIKE ?)
         ORDER BY o.id DESC LIMIT 6`,
        [...oppVis.params, like, like, like],
      ),
      this.db.query(
        `SELECT e.id, e.company_id, e.subject, e.from_email, e.sent_at, c.name AS company_name
         FROM crm_emails e
         INNER JOIN crm_companies c ON c.id = e.company_id
         WHERE ${compVis.sql}
           AND (e.subject LIKE ? OR e.snippet LIKE ? OR e.from_email LIKE ? OR c.name LIKE ?)
         ORDER BY e.sent_at DESC LIMIT 5`,
        [...compVis.params, like, like, like, like],
      ),
      this.db.query<any[]>(
        `SELECT c.country AS label, c.region AS sub, COUNT(*) AS count
         FROM crm_companies c
         WHERE ${compVis.sql} AND c.country IS NOT NULL AND c.country <> '' AND c.country LIKE ?
         GROUP BY c.country, c.region
         ORDER BY count DESC LIMIT 4`,
        [...compVis.params, like],
      ),
      this.db.query<any[]>(
        `SELECT c.region AS label, COUNT(*) AS count
         FROM crm_companies c
         WHERE ${compVis.sql} AND c.region IS NOT NULL AND c.region <> '' AND c.region LIKE ?
         GROUP BY c.region
         ORDER BY count DESC LIMIT 3`,
        [...compVis.params, like],
      ),
    ]);

    const places = [
      ...regions.map((r) => ({ kind: 'region', label: r.label, sub: 'Region', count: Number(r.count || 0) })),
      ...countries.map((c) => ({ kind: 'country', label: c.label, sub: c.sub || 'Country', count: Number(c.count || 0) })),
    ];

    return { companies, contacts, opportunities, emails, places };
  }

  async getViewPrefs(userId: number, screenKey: string) {
    const rows = await this.db.query<any[]>(
      `SELECT * FROM crm_user_view_prefs WHERE user_id = ? AND screen_key = ? AND is_default = 1 LIMIT 1`,
      [userId, screenKey],
    );
    return rows?.[0] || null;
  }

  async saveViewPrefs(userId: number, screenKey: string, body: any) {
    await this.db.execute(
      `INSERT INTO crm_user_view_prefs (user_id, screen_key, view_name, is_default, column_order, hidden_columns, density, view_mode)
       VALUES (?, ?, 'default', 1, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         column_order = VALUES(column_order),
         hidden_columns = VALUES(hidden_columns),
         density = VALUES(density),
         view_mode = VALUES(view_mode)`,
      [
        userId,
        screenKey,
        body?.column_order || null,
        body?.hidden_columns || null,
        body?.density || 'comfortable',
        body?.view_mode || 'table',
      ],
    );
    return { ok: true };
  }

  async createActivity(user: CrmAuthUser, body: any) {
    const res = await this.db.execute(
      `INSERT INTO crm_activities (company_id, contact_id, opportunity_id, activity_type, subject, body, due_at, assigned_to, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body?.company_id ? Number(body.company_id) : null,
        body?.contact_id ? Number(body.contact_id) : null,
        body?.opportunity_id ? Number(body.opportunity_id) : null,
        body?.activity_type || 'NOTE',
        body?.subject || null,
        body?.body || null,
        body?.due_at || null,
        body?.assigned_to ? Number(body.assigned_to) : user.id,
        user.id,
      ],
    );
    return { id: Number(res.insertId) };
  }

  async updateActivityNote(id: number, noteBody?: string | null) {
    const rows = await this.db.query<any[]>(
      `SELECT id FROM crm_activities WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!rows?.[0]) throw new BadRequestException('Activity not found.');
    const cleaned = String(noteBody ?? '').trim() || null;
    await this.db.execute(`UPDATE crm_activities SET body = ? WHERE id = ?`, [cleaned, id]);
    return { id, body: cleaned };
  }

  getTasks(user: CrmAuthUser) {
    const whereUser =
      user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN'
        ? ''
        : `AND (a.assigned_to = ${Number(user.id)} OR a.created_by = ${Number(user.id)})`;
    return this.db.query(
      `SELECT
        a.*,
        c.name AS company_name,
        o.title AS opportunity_title,
        o.status AS opportunity_status,
        o.amount AS opportunity_amount,
        o.currency AS opportunity_currency,
        s.stage_name,
        u.full_name AS assigned_to_name,
        DATEDIFF(NOW(), COALESCE((SELECT MAX(a2.created_at) FROM crm_activities a2 WHERE a2.opportunity_id = o.id), o.updated_at, o.created_at)) AS days_idle,
        DATEDIFF(NOW(), COALESCE((SELECT MAX(a2.created_at) FROM crm_activities a2 WHERE a2.opportunity_id = o.id AND a2.activity_type = 'STAGE_CHANGE'), o.created_at)) AS days_in_stage
       FROM crm_activities a
       LEFT JOIN crm_companies c ON c.id = a.company_id
       LEFT JOIN crm_opportunities o ON o.id = a.opportunity_id
       LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
       LEFT JOIN crm_users u ON u.id = a.assigned_to
       WHERE a.activity_type = 'TASK'
         AND (o.id IS NULL OR o.deleted_at IS NULL)
         ${whereUser}
       ORDER BY a.completed_at IS NOT NULL, a.due_at IS NULL, a.due_at ASC, a.id DESC
       LIMIT 200`,
    );
  }

  async toggleTask(id: number) {
    const rows = await this.db.query<any[]>(
      `SELECT id, completed_at FROM crm_activities WHERE id = ? AND activity_type = 'TASK' LIMIT 1`,
      [id],
    );
    if (!rows?.[0]) throw new BadRequestException('Task not found.');
    const next = rows[0].completed_at ? null : new Date();
    await this.db.execute(`UPDATE crm_activities SET completed_at = ? WHERE id = ?`, [next, id]);
    return { id, completed_at: next };
  }

  async getDashboardSummary(user: CrmAuthUser, division?: number | null) {
    const compVis = buildCompanyVisibilityWhere(user, 'c', division);
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', division);

    const [companyStats] = await this.db.query<any[]>(
      `SELECT
        COUNT(*) AS total_companies,
        SUM(CASE WHEN c.customer_type = 'CURRENT' THEN 1 ELSE 0 END) AS current_count,
        SUM(CASE WHEN c.customer_type = 'SAMPLE' THEN 1 ELSE 0 END) AS sample_count,
        SUM(CASE WHEN c.customer_type = 'POTENTIAL' THEN 1 ELSE 0 END) AS potential_count
       FROM crm_companies c WHERE ${compVis.sql}`,
      compVis.params,
    );

    const [oppStats] = await this.db.query<any[]>(
      `SELECT
        COUNT(*) AS open_opps,
        COALESCE(SUM(o.amount_usd), 0) AS pipeline_usd,
        COALESCE(SUM(CASE WHEN o.win_probability >= 70 THEN o.amount_usd ELSE 0 END), 0) AS likely_usd,
        SUM(CASE WHEN o.win_probability >= 70 THEN 1 ELSE 0 END) AS likely_count,
        COALESCE(SUM(o.amount_usd * o.win_probability / 100), 0) AS weighted_usd
       FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE ${oppVis.sql} AND o.status = 'OPEN'`,
      oppVis.params,
    );

    const byCountry = await this.db.query<any[]>(
      `SELECT
        c.country,
        c.region,
        mc.alpha3,
        COUNT(DISTINCT c.id) AS company_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'POTENTIAL' THEN c.id END) AS potential_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'CURRENT' THEN c.id END) AS current_count,
        COUNT(DISTINCT CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.id END) AS open_opp_count,
        COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.amount_usd ELSE 0 END), 0) AS open_opp_usd
       FROM crm_companies c
       LEFT JOIN crm_countries mc ON mc.country = c.country
       LEFT JOIN crm_opportunities o ON o.company_id = c.id
       WHERE ${compVis.sql} AND c.country IS NOT NULL
       GROUP BY c.country, c.region, mc.alpha3
       ORDER BY company_count DESC`,
      compVis.params,
    );

    const byRegion = await this.db.query<any[]>(
      `SELECT
        c.region,
        COUNT(DISTINCT c.id) AS company_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'CURRENT' THEN c.id END) AS current_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'SAMPLE' THEN c.id END) AS sample_count,
        COUNT(DISTINCT CASE WHEN c.customer_type = 'POTENTIAL' THEN c.id END) AS potential_count,
        COUNT(DISTINCT CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.id END) AS open_opp_count,
        COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.deleted_at IS NULL THEN o.amount_usd ELSE 0 END), 0) AS open_opp_usd
       FROM crm_companies c
       LEFT JOIN crm_opportunities o ON o.company_id = c.id
       WHERE ${compVis.sql} AND c.region IS NOT NULL AND c.region <> ''
       GROUP BY c.region
       ORDER BY company_count DESC`,
      compVis.params,
    );

    const byCloseMonth = await this.db.query<any[]>(
      `SELECT
        COALESCE(DATE_FORMAT(o.expected_close_date, '%Y-%m'), 'NO_DATE') AS month_key,
        COUNT(*) AS deal_count,
        COALESCE(SUM(o.amount_usd), 0) AS total_usd,
        COALESCE(SUM(CASE WHEN o.win_probability >= 70 THEN o.amount_usd ELSE 0 END), 0) AS likely_usd,
        SUM(CASE WHEN o.win_probability >= 70 THEN 1 ELSE 0 END) AS likely_count,
        ROUND(COALESCE(AVG(o.win_probability), 0), 0) AS avg_win_pct,
        COALESCE(SUM(o.amount_usd * o.win_probability / 100), 0) AS weighted_usd
       FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE ${oppVis.sql} AND o.status = 'OPEN'
       GROUP BY COALESCE(DATE_FORMAT(o.expected_close_date, '%Y-%m'), 'NO_DATE')
       ORDER BY (month_key = 'NO_DATE') ASC, month_key ASC`,
      oppVis.params,
    );

    const byStage = await this.db.query<any[]>(
      `SELECT
        s.id AS stage_id,
        s.stage_name,
        COUNT(o.id) AS deal_count,
        COALESCE(SUM(o.amount_usd), 0) AS total_usd
       FROM crm_pipeline_stages s
       LEFT JOIN crm_opportunities o ON o.stage_id = s.id AND o.deleted_at IS NULL AND o.status = 'OPEN'
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE s.is_won = 0 AND s.is_lost = 0
         AND (o.id IS NULL OR (${oppVis.sql}))
       GROUP BY s.id, s.stage_name, s.sort_order
       ORDER BY s.sort_order ASC`,
      oppVis.params,
    );

    return { companyStats, oppStats, byCountry, byRegion, byStage, byCloseMonth };
  }

  async getCloseMonthDeals(user: CrmAuthUser, monthKey: string, division?: number | null) {
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', division);
    const isNoDate = !monthKey || monthKey === 'NO_DATE';
    const monthFilter = isNoDate
      ? 'o.expected_close_date IS NULL'
      : `DATE_FORMAT(o.expected_close_date, '%Y-%m') = ?`;
    const params = isNoDate ? oppVis.params : [...oppVis.params, monthKey];

    return this.db.query<any[]>(
      `SELECT
        o.id,
        o.title,
        o.amount,
        o.currency,
        o.amount_usd,
        o.win_probability,
        o.expected_close_date,
        c.id AS company_id,
        c.name AS company_name,
        c.country,
        s.stage_name,
        u.full_name AS owner_name
       FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
       LEFT JOIN crm_users u ON u.id = o.owner_id
       WHERE ${oppVis.sql} AND o.status = 'OPEN' AND ${monthFilter}
       ORDER BY o.win_probability DESC, o.amount_usd DESC, o.expected_close_date ASC`,
      params,
    );
  }

  private async ensureAiBriefTable() {
    if (this.aiBriefTableReady) return;
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS crm_ai_dashboard_briefs (
        cache_key VARCHAR(120) NOT NULL PRIMARY KEY,
        user_id INT NOT NULL,
        role VARCHAR(32) NOT NULL,
        division_id INT NULL,
        brief_date DATE NOT NULL,
        mode VARCHAR(24) NOT NULL,
        brief_json LONGTEXT NOT NULL,
        metrics_json LONGTEXT NULL,
        model VARCHAR(64) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_user_date (user_id, brief_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    this.aiBriefTableReady = true;
  }

  private buildAiBriefCacheKey(user: CrmAuthUser, isAdmin: boolean, division?: number | null) {
    const todayIso = new Date().toISOString().slice(0, 10);
    return {
      todayIso,
      mode: isAdmin ? 'EXECUTIVE' : 'REP',
      cacheKey: `${user.id}:${isAdmin ? 'EXEC' : 'REP'}:${division || 'ALL'}:${todayIso}`,
    };
  }

  private safeJsonParse<T>(raw: any, fallback: T): T {
    if (raw == null) return fallback;
    if (typeof raw !== 'string') return raw as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  async getDashboardAiBrief(user: CrmAuthUser, division?: number | null) {
    await this.ensureAiBriefTable();
    const isAdmin = user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN';
    const { mode, cacheKey } = this.buildAiBriefCacheKey(user, isAdmin, division);

    const rows = await this.db.query<any[]>(
      `SELECT mode, brief_json, metrics_json, model, created_at
       FROM crm_ai_dashboard_briefs
       WHERE cache_key = ?
       LIMIT 1`,
      [cacheKey],
    );

    const row = rows?.[0];
    if (!row) {
      return {
        cached: false,
        mode,
        generated_at: null,
        model: null,
        metrics: null,
        brief: null,
      };
    }

    return {
      cached: true,
      mode: row.mode || mode,
      generated_at: row.created_at,
      model: row.model || null,
      metrics: this.safeJsonParse(row.metrics_json, null),
      brief: this.safeJsonParse(row.brief_json, null),
    };
  }

  private async collectDashboardBriefMetrics(
    user: CrmAuthUser,
    isAdmin: boolean,
    division?: number | null,
  ) {
    const compVis = buildCompanyVisibilityWhere(user, 'c', division);
    const oppVis = buildOpportunityVisibilityWhere(user, 'o', 'c', division);

    let repCompSql = compVis.sql;
    let repCompParams = [...compVis.params];
    let repOppSql = oppVis.sql;
    let repOppParams = [...oppVis.params];

    if (!isAdmin) {
      const assignedCheck = await this.db.query<any[]>(
        `SELECT COUNT(*) AS cnt FROM crm_companies c
         WHERE ${compVis.sql} AND (c.sales_person_id = ? OR c.account_holder_id = ?)`,
        [...compVis.params, user.id, user.id],
      );
      if (Number(assignedCheck?.[0]?.cnt || 0) > 0) {
        repCompSql = `(${compVis.sql}) AND (c.sales_person_id = ? OR c.account_holder_id = ?)`;
        repCompParams = [...compVis.params, user.id, user.id];
        repOppSql = `(${oppVis.sql}) AND (o.owner_id = ? OR c.sales_person_id = ? OR c.account_holder_id = ?)`;
        repOppParams = [...oppVis.params, user.id, user.id, user.id];
      }
    }

    const unansweredHours = isAdmin ? 48 : 24;
    const silentDays = isAdmin ? 45 : 30;
    const taskOwnerClause = isAdmin
      ? ''
      : `AND (a.assigned_to = ${Number(user.id)} OR a.created_by = ${Number(user.id)})`;

    const [
      oppSnapRows,
      unansweredEmails,
      silentAccounts,
      overdueTasks,
      priorityDeals,
    ] = await Promise.all([
      this.db.query<any[]>(
        `SELECT
          SUM(CASE WHEN o.status = 'OPEN' THEN 1 ELSE 0 END) AS open_opps,
          COALESCE(SUM(CASE WHEN o.status = 'OPEN' THEN o.amount_usd ELSE 0 END), 0) AS pipeline_usd,
          COALESCE(SUM(CASE WHEN o.status = 'OPEN' AND o.win_probability >= 70 THEN o.amount_usd ELSE 0 END), 0) AS likely_usd,
          SUM(CASE WHEN o.status = 'OPEN' AND o.win_probability >= 70 THEN 1 ELSE 0 END) AS likely_count,
          SUM(CASE WHEN o.status = 'WON' AND o.updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS won_30d_count,
          COALESCE(SUM(CASE WHEN o.status = 'WON' AND o.updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN o.amount_usd ELSE 0 END), 0) AS won_30d_usd,
          SUM(CASE WHEN o.status = 'LOST' AND o.updated_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS lost_30d_count
         FROM crm_opportunities o
         LEFT JOIN crm_companies c ON c.id = o.company_id
         WHERE ${repOppSql}`,
        repOppParams,
      ),
      this.db.query<any[]>(
        `SELECT
          c.id AS company_id,
          c.name AS company_name,
          c.country,
          c.customer_type,
          e.subject,
          TIMESTAMPDIFF(HOUR, e.sent_at, NOW()) AS hours_waiting,
          sp.full_name AS sales_person_name
         FROM (
           SELECT e1.company_id, MAX(e1.sent_at) AS max_sent_at
           FROM crm_emails e1
           WHERE e1.sent_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
           GROUP BY e1.company_id
         ) latest
         INNER JOIN crm_emails e ON e.company_id = latest.company_id AND e.sent_at = latest.max_sent_at
         INNER JOIN crm_companies c ON c.id = e.company_id
         LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
         WHERE ${repCompSql}
           AND e.direction = 'INBOUND'
           AND e.sent_at < DATE_SUB(NOW(), INTERVAL ${unansweredHours} HOUR)
         ORDER BY e.sent_at ASC
         LIMIT 8`,
        repCompParams,
      ),
      this.db.query<any[]>(
        `SELECT
          c.id AS company_id,
          c.name AS company_name,
          c.country,
          c.customer_type,
          DATEDIFF(NOW(), COALESCE(
            NULLIF(GREATEST(
              COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.company_id = c.id), '1970-01-01 00:00:00'),
              COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.company_id = c.id), '1970-01-01 00:00:00')
            ), '1970-01-01 00:00:00'),
            c.created_at
          )) AS days_silent,
          sp.full_name AS sales_person_name
         FROM crm_companies c
         LEFT JOIN crm_users sp ON sp.id = c.sales_person_id
         WHERE ${repCompSql}
           AND c.customer_type IN ('CURRENT', 'SAMPLE')
         HAVING days_silent >= ${silentDays}
         ORDER BY (c.customer_type = 'CURRENT') DESC, days_silent DESC
         LIMIT 8`,
        repCompParams,
      ),
      this.db.query<any[]>(
        `SELECT
          a.id,
          a.subject,
          a.due_at,
          (a.due_at IS NOT NULL AND a.due_at < NOW()) AS is_overdue,
          a.company_id,
          c.name AS company_name,
          o.title AS opportunity_title,
          u.full_name AS assigned_to_name
         FROM crm_activities a
         LEFT JOIN crm_companies c ON c.id = a.company_id
         LEFT JOIN crm_opportunities o ON o.id = a.opportunity_id
         LEFT JOIN crm_users u ON u.id = a.assigned_to
         WHERE a.activity_type = 'TASK'
           AND a.completed_at IS NULL
           AND (o.id IS NULL OR o.deleted_at IS NULL)
           AND (a.due_at IS NULL OR a.due_at <= DATE_ADD(NOW(), INTERVAL 3 DAY))
           ${taskOwnerClause}
         ORDER BY (a.due_at IS NULL) ASC, a.due_at ASC
         LIMIT 8`,
      ),
      this.db.query<any[]>(
        `SELECT
          o.id,
          o.title,
          o.company_id,
          c.name AS company_name,
          o.amount_usd,
          o.win_probability,
          DATE_FORMAT(o.expected_close_date, '%Y-%m-%d') AS expected_close_date,
          s.stage_name,
          u.full_name AS owner_name
         FROM crm_opportunities o
         LEFT JOIN crm_companies c ON c.id = o.company_id
         LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
         LEFT JOIN crm_users u ON u.id = o.owner_id
         WHERE ${repOppSql} AND o.status = 'OPEN'
         ORDER BY (o.expected_close_date IS NULL) ASC, o.expected_close_date ASC, o.win_probability DESC, o.amount_usd DESC
         LIMIT 8`,
        repOppParams,
      ),
    ]);

    const oppSnap = oppSnapRows?.[0] || {};
    const overdueCount = (overdueTasks || []).filter((t) => Number(t.is_overdue) === 1).length;
    const closingSoonCount = (priorityDeals || []).filter((d) => {
      if (!d.expected_close_date) return false;
      const diffDays = (new Date(d.expected_close_date).getTime() - Date.now()) / 86400000;
      return diffDays <= 30;
    }).length;

    return {
      scope: isAdmin ? 'EXECUTIVE' : 'REP',
      unanswered_threshold_hours: unansweredHours,
      silent_threshold_days: silentDays,
      open_opps: Number(oppSnap.open_opps || 0),
      pipeline_usd: Number(oppSnap.pipeline_usd || 0),
      likely_usd: Number(oppSnap.likely_usd || 0),
      likely_count: Number(oppSnap.likely_count || 0),
      won_30d_count: Number(oppSnap.won_30d_count || 0),
      won_30d_usd: Number(oppSnap.won_30d_usd || 0),
      lost_30d_count: Number(oppSnap.lost_30d_count || 0),
      unanswered_count: (unansweredEmails || []).length,
      silent_accounts_count: (silentAccounts || []).length,
      overdue_tasks_count: overdueCount,
      due_soon_tasks_count: (overdueTasks || []).length,
      closing_soon_count: closingSoonCount,
      unanswered_emails: unansweredEmails || [],
      silent_accounts: silentAccounts || [],
      tasks: overdueTasks || [],
      priority_deals: priorityDeals || [],
    };
  }

  async generateDashboardAiBrief(
    user: CrmAuthUser,
    division?: number | null,
    refresh = false,
  ) {
    await this.ensureAiBriefTable();
    const isAdmin = user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN';

    if (!refresh) {
      const existing = await this.getDashboardAiBrief(user, division);
      if (existing.cached && existing.brief) {
        return existing;
      }
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }

    const metrics = await this.collectDashboardBriefMetrics(user, isAdmin, division);
    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();

    const roleInstruction = isAdmin
      ? `You are an executive sales analyst for Earthfoam (a Sri Lankan natural latex mattress & foam manufacturer). Produce a crisp Executive Brief for management summarizing pipeline health, likely wins, unanswered customer inquiries (>${metrics.unanswered_threshold_hours}h), silent key accounts (${metrics.silent_threshold_days}+ days), and overdue follow-ups.`
      : `You are a daily sales coach for ${user.full_name || 'the sales rep'} at Earthfoam (a Sri Lankan natural latex manufacturer). Produce a crisp, motivating Daily Action Plan prioritized by urgency: unanswered customer emails, overdue/due-today tasks, closing-soon deals, and silent assigned accounts.`;

    const prompt = `${roleInstruction}

Strict rules:
- Use ONLY the company names, deal titles, IDs, and numbers present in the JSON below. Never invent data.
- Keep every bullet short, specific, and scannable for a busy reader.
- Return valid JSON matching this exact schema:
{
  "headline": "1 crisp sentence summarizing today's top takeaway",
  "highlights": ["3-4 short factual bullets with numbers and company names"],
  "priority_actions": [
    {
      "title": "Short action title (max 8 words)",
      "detail": "1 concise sentence explaining why and what to do",
      "urgency": "HIGH",
      "company_id": 123,
      "action_type": "EMAIL"
    }
  ],
  "risks_or_alerts": ["2-3 short risk bullets, or empty array if none"]
}

Rules for priority_actions:
- Return 3 to 5 items sorted highest urgency first.
- urgency must be one of: "HIGH", "MEDIUM", "LOW".
- action_type must be one of: "EMAIL", "COMPANY", "TASK", "OPPORTUNITY".
- Set company_id to the exact numeric company_id from the data when applicable, or null if not tied to a company.

CRM Data Snapshot:
${JSON.stringify(metrics)}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new BadRequestException(
        `Gemini API request failed (${res.status}): ${errText.slice(0, 200)}`,
      );
    }

    const json = (await res.json()) as any;
    const rawText: string =
      json?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p?.text || '')
        .join('')
        .trim() || '';

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    const parsed = this.safeJsonParse<any>(cleaned, null);
    if (!parsed || typeof parsed !== 'object') {
      throw new BadRequestException('AI returned an unexpected format. Please try refreshing.');
    }

    const brief = {
      headline: String(parsed.headline || 'Pipeline & account summary ready.').trim(),
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.map((x: any) => String(x)).filter(Boolean).slice(0, 5)
        : [],
      priority_actions: Array.isArray(parsed.priority_actions)
        ? parsed.priority_actions.slice(0, 5).map((a: any) => ({
            title: String(a?.title || 'Follow up').trim(),
            detail: String(a?.detail || '').trim(),
            urgency: ['HIGH', 'MEDIUM', 'LOW'].includes(String(a?.urgency || '').toUpperCase())
              ? String(a.urgency).toUpperCase()
              : 'MEDIUM',
            company_id: a?.company_id ? Number(a.company_id) : null,
            action_type: ['EMAIL', 'COMPANY', 'TASK', 'OPPORTUNITY'].includes(
              String(a?.action_type || '').toUpperCase(),
            )
              ? String(a.action_type).toUpperCase()
              : 'COMPANY',
          }))
        : [],
      risks_or_alerts: Array.isArray(parsed.risks_or_alerts)
        ? parsed.risks_or_alerts.map((x: any) => String(x)).filter(Boolean).slice(0, 4)
        : [],
    };

    const { todayIso, mode, cacheKey } = this.buildAiBriefCacheKey(user, isAdmin, division);

    await this.db.execute(
      `INSERT INTO crm_ai_dashboard_briefs
        (cache_key, user_id, role, division_id, brief_date, mode, brief_json, metrics_json, model)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        role = VALUES(role),
        division_id = VALUES(division_id),
        mode = VALUES(mode),
        brief_json = VALUES(brief_json),
        metrics_json = VALUES(metrics_json),
        model = VALUES(model),
        created_at = CURRENT_TIMESTAMP`,
      [
        cacheKey,
        user.id,
        user.role,
        division || null,
        todayIso,
        mode,
        JSON.stringify(brief),
        JSON.stringify(metrics),
        model,
      ],
    );

    return {
      cached: false,
      mode,
      generated_at: new Date().toISOString(),
      model,
      metrics,
      brief,
    };
  }
}
