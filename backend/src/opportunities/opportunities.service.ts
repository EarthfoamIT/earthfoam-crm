import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DbService } from '../db/db.service';
import {
  CrmAuthUser,
  buildCompanyVisibilityWhere,
  buildOpportunityVisibilityWhere,
  splitCsv,
} from '../common/visibility.util';

const APPROX_USD_RATES: Record<string, number> = {
  USD: 1,
  CAD: 0.72,
  AUD: 0.65,
  EUR: 1.08,
  GBP: 1.27,
  LKR: 1 / 300,
};

function toUsd(amount: number, currency: string): number {
  const rate = APPROX_USD_RATES[String(currency || 'USD').toUpperCase()] ?? 1;
  return Number((amount * rate).toFixed(2));
}

@Injectable()
export class OpportunitiesService {
  constructor(private readonly db: DbService) {}

  async list(user: CrmAuthUser, query: Record<string, string>) {
    const requestedDiv = query.division ? Number(query.division) : null;
    const vis = buildOpportunityVisibilityWhere(user, 'o', 'c', requestedDiv);
    const clauses = [vis.sql];
    const params = [...vis.params];

    if (query.status) {
      clauses.push(`o.status = ?`);
      params.push(query.status);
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
    if (query.search) {
      const q = `%${query.search.trim()}%`;
      clauses.push(`(o.title LIKE ? OR c.name LIKE ?)`);
      params.push(q, q);
    }

    return this.db.query(
      `SELECT
        o.*,
        s.stage_name,
        s.sort_order AS stage_sort_order,
        s.is_won,
        s.is_lost,
        c.name AS company_name,
        c.country AS company_country,
        c.region AS company_region,
        c.customer_type,
        c.erp_customer_id,
        ct.full_name AS contact_name,
        u.full_name AS owner_name,
        t.name AS team_name,
        (SELECT a.body FROM crm_activities a
         WHERE a.opportunity_id = o.id AND a.body IS NOT NULL AND TRIM(a.body) <> ''
         ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latest_note,
        (SELECT MIN(a.due_at) FROM crm_activities a
         WHERE a.opportunity_id = o.id AND a.activity_type = 'TASK' AND a.completed_at IS NULL AND a.due_at IS NOT NULL) AS next_followup_at,
        (SELECT a.subject FROM crm_activities a
         WHERE a.opportunity_id = o.id AND a.activity_type = 'TASK' AND a.completed_at IS NULL
         ORDER BY a.due_at IS NULL, a.due_at ASC, a.id ASC LIMIT 1) AS next_followup_subject,
        (SELECT COUNT(*) FROM crm_activities a
         WHERE a.opportunity_id = o.id AND a.activity_type = 'TASK' AND a.completed_at IS NULL) AS open_followup_count,
        DATEDIFF(NOW(), COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.opportunity_id = o.id), o.updated_at, o.created_at)) AS days_idle,
        DATEDIFF(NOW(), COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.opportunity_id = o.id AND a.activity_type = 'STAGE_CHANGE'), o.created_at)) AS days_in_stage
       FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       LEFT JOIN crm_contacts ct ON ct.id = o.contact_id
       LEFT JOIN crm_pipeline_stages s ON s.id = o.stage_id
       LEFT JOIN crm_users u ON u.id = o.owner_id
       LEFT JOIN crm_teams t ON t.id = o.team_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY o.expected_close_date IS NULL, o.expected_close_date ASC, o.id DESC`,
      params,
    );
  }

  async create(user: CrmAuthUser, body: any) {
    const title = String(body?.title || '').trim();
    if (!title) throw new BadRequestException('Opportunity title is required.');
    if (!body?.company_id && !body?.contact_id) {
      throw new BadRequestException('Opportunity must be linked to a company or contact.');
    }

    const erpCompanyId =
      user.role === 'SUPER_ADMIN'
        ? Number(body?.erp_company_id || 3)
        : (user.erp_company_id ?? 3);

    const amount = Number(body?.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new BadRequestException('Amount must be 0 or greater.');
    }
    const currency = String(body?.currency || (erpCompanyId === 7 ? 'LKR' : 'USD')).toUpperCase();
    const winProb = Number(body?.win_probability ?? 20);
    if (!Number.isFinite(winProb) || winProb < 0 || winProb > 100) {
      throw new BadRequestException('Win probability must be between 0 and 100.');
    }

    let stageId = body?.stage_id ? Number(body.stage_id) : null;
    if (!stageId) {
      const stages = await this.db.query<any[]>(
        `SELECT id FROM crm_pipeline_stages WHERE erp_company_id = ? ORDER BY sort_order ASC LIMIT 1`,
        [erpCompanyId],
      );
      stageId = stages?.[0]?.id;
    }

    const res = await this.db.execute(
      `INSERT INTO crm_opportunities
        (erp_company_id, company_id, contact_id, stage_id, title, amount, currency, amount_usd,
         win_probability, expected_close_date, status, owner_id, team_id, visibility, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
      [
        erpCompanyId,
        body?.company_id ? Number(body.company_id) : null,
        body?.contact_id ? Number(body.contact_id) : null,
        stageId,
        title,
        amount,
        currency,
        toUsd(amount, currency),
        winProb,
        body?.expected_close_date || null,
        body?.owner_id ? Number(body.owner_id) : user.id,
        body?.team_id ? Number(body.team_id) : user.teamIds[0] || null,
        body?.visibility || 'TEAM',
        user.id,
      ],
    );

    return { id: Number(res.insertId), title };
  }

  async moveStage(
    user: CrmAuthUser,
    id: number,
    stageId: number,
    lostReason?: string,
    note?: string,
  ) {
    const vis = buildOpportunityVisibilityWhere(user, 'o', 'c', null);
    const existing = await this.db.query<any[]>(
      `SELECT o.* FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE o.id = ? AND ${vis.sql} LIMIT 1`,
      [id, ...vis.params],
    );
    const opp = existing?.[0];
    if (!opp) throw new NotFoundException('Opportunity not found or access denied.');

    const stages = await this.db.query<any[]>(
      `SELECT * FROM crm_pipeline_stages WHERE id = ? LIMIT 1`,
      [stageId],
    );
    const stage = stages?.[0];
    if (!stage) throw new BadRequestException('Invalid pipeline stage.');

    if (stage.is_lost && !String(lostReason || note || '').trim()) {
      throw new BadRequestException('Lost reason is required when moving to Lost.');
    }

    const prevStages = await this.db.query<any[]>(
      `SELECT stage_name FROM crm_pipeline_stages WHERE id = ? LIMIT 1`,
      [opp.stage_id],
    );
    const prevStageName = prevStages?.[0]?.stage_name || null;

    const status = stage.is_won ? 'WON' : stage.is_lost ? 'LOST' : 'OPEN';
    const actualClose = stage.is_won || stage.is_lost ? new Date().toISOString().slice(0, 10) : null;
    const reasonVal = stage.is_lost ? String(lostReason || note || '').trim() : null;

    await this.db.execute(
      `UPDATE crm_opportunities
       SET stage_id = ?, win_probability = ?, status = ?, actual_close_date = ?, lost_reason = ?
       WHERE id = ?`,
      [stageId, stage.default_win_pct, status, actualClose, reasonVal, id],
    );

    const activityBody = reasonVal
      ? `Reason: ${reasonVal}`
      : String(note || '').trim() || null;

    const recentMoves = await this.db.query<any[]>(
      `SELECT id, subject, TIMESTAMPDIFF(MINUTE, created_at, NOW()) AS mins_ago
       FROM crm_activities
       WHERE opportunity_id = ? AND activity_type = 'STAGE_CHANGE'
       ORDER BY id DESC LIMIT 1`,
      [id],
    );
    const latestMove = recentMoves?.[0];
    const isImmediateRevert = Boolean(
      latestMove &&
      prevStageName &&
      Number(latestMove.mins_ago) <= 15 &&
      latestMove.subject === `Stage: ${stage.stage_name} → ${prevStageName}`,
    );

    if (isImmediateRevert) {
      await this.db.execute(`DELETE FROM crm_activities WHERE id = ?`, [latestMove.id]);
      if (activityBody) {
        await this.db.execute(
          `INSERT INTO crm_activities (company_id, contact_id, opportunity_id, activity_type, subject, body, created_by)
           VALUES (?, ?, ?, 'NOTE', ?, ?, ?)`,
          [
            opp.company_id,
            opp.contact_id,
            id,
            `Reverted to ${stage.stage_name}`,
            activityBody,
            user.id,
          ],
        );
      }
      return { ok: true, id, stage_id: stageId, status, reverted: true };
    }

    await this.db.execute(
      `INSERT INTO crm_activities (company_id, contact_id, opportunity_id, activity_type, subject, body, created_by)
       VALUES (?, ?, ?, 'STAGE_CHANGE', ?, ?, ?)`,
      [
        opp.company_id,
        opp.contact_id,
        id,
        prevStageName ? `Stage: ${prevStageName} → ${stage.stage_name}` : `Stage moved to ${stage.stage_name}`,
        activityBody,
        user.id,
      ],
    );

    return { ok: true, id, stage_id: stageId, status, reverted: false };
  }

  async getActivities(user: CrmAuthUser, id: number) {
    const vis = buildOpportunityVisibilityWhere(user, 'o', 'c', null);
    const existing = await this.db.query<any[]>(
      `SELECT o.id FROM crm_opportunities o LEFT JOIN crm_companies c ON c.id = o.company_id WHERE o.id = ? AND ${vis.sql} LIMIT 1`,
      [id, ...vis.params],
    );
    if (!existing?.[0]) throw new NotFoundException('Opportunity not found.');
    return this.db.query(
      `SELECT a.*, u.full_name AS created_by_name, au.full_name AS assigned_to_name
       FROM crm_activities a
       LEFT JOIN crm_users u ON u.id = a.created_by
       LEFT JOIN crm_users au ON au.id = a.assigned_to
       WHERE a.opportunity_id = ?
       ORDER BY a.created_at DESC, a.id DESC`,
      [id],
    );
  }

  async update(user: CrmAuthUser, id: number, body: any) {
    const vis = buildOpportunityVisibilityWhere(user, 'o', 'c', null);
    const existing = await this.db.query<any[]>(
      `SELECT o.* FROM crm_opportunities o
       LEFT JOIN crm_companies c ON c.id = o.company_id
       WHERE o.id = ? AND ${vis.sql} LIMIT 1`,
      [id, ...vis.params],
    );
    if (!existing?.[0]) throw new NotFoundException('Opportunity not found or access denied.');

    const fields: string[] = [];
    const params: any[] = [];
    if (body.title !== undefined) {
      const title = String(body.title || '').trim();
      if (!title) throw new BadRequestException('Title cannot be empty.');
      fields.push('title = ?');
      params.push(title);
    }
    if (body.amount !== undefined || body.currency !== undefined) {
      const amt = Number(body.amount ?? existing[0].amount ?? 0);
      const cur = String(body.currency ?? existing[0].currency ?? 'USD').toUpperCase();
      if (!Number.isFinite(amt) || amt < 0) throw new BadRequestException('Invalid amount.');
      fields.push('amount = ?', 'currency = ?', 'amount_usd = ?');
      params.push(amt, cur, toUsd(amt, cur));
    }
    if (body.win_probability !== undefined) {
      const wp = Number(body.win_probability);
      if (!Number.isFinite(wp) || wp < 0 || wp > 100) {
        throw new BadRequestException('Win probability must be 0–100.');
      }
      fields.push('win_probability = ?');
      params.push(wp);
    }
    for (const col of ['expected_close_date', 'visibility', 'lost_reason']) {
      if (body[col] !== undefined) {
        fields.push(`${col} = ?`);
        params.push(body[col] === '' ? null : body[col]);
      }
    }
    if (body.company_id !== undefined && body.company_id) {
      const compVis = buildCompanyVisibilityWhere(user, 'c', null);
      const compRows = await this.db.query<any[]>(
        `SELECT c.id FROM crm_companies c WHERE c.id = ? AND ${compVis.sql} LIMIT 1`,
        [Number(body.company_id), ...compVis.params],
      );
      if (!compRows?.[0]) {
        throw new ForbiddenException('You do not have access to the target company.');
      }
    }
    for (const fk of ['owner_id', 'team_id', 'company_id', 'contact_id']) {
      if (body[fk] !== undefined) {
        fields.push(`${fk} = ?`);
        params.push(body[fk] ? Number(body[fk]) : null);
      }
    }
    if (fields.length > 0) {
      params.push(id);
      await this.db.execute(`UPDATE crm_opportunities SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    const [updated] = await this.db.query<any[]>(`SELECT * FROM crm_opportunities WHERE id = ?`, [id]);
    return updated;
  }

  async softDelete(user: CrmAuthUser, id: number) {
    const vis = buildOpportunityVisibilityWhere(user, 'o', 'c', null);
    const existing = await this.db.query<any[]>(
      `SELECT o.id FROM crm_opportunities o LEFT JOIN crm_companies c ON c.id = o.company_id WHERE o.id = ? AND ${vis.sql} LIMIT 1`,
      [id, ...vis.params],
    );
    if (!existing?.[0]) throw new NotFoundException('Opportunity not found.');
    await this.db.execute(`UPDATE crm_opportunities SET deleted_at = NOW() WHERE id = ?`, [id]);
    return { ok: true, id };
  }
}
