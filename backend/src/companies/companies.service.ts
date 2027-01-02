import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { DbService } from '../db/db.service';
import { ErpBridgeService } from '../erp-bridge/erp-bridge.service';
import {
  CrmAuthUser,
  buildCompanyVisibilityWhere,
  emailPrivacySql,
  isAdminRole,
  isInternalStaffEmail,
  normalizeCompanyName,
  sanitizeEmailDomains,
  sanitizeHttpUrl,
  splitCsv,
} from '../common/visibility.util';
import { reserveDailyTextAiQuota } from '../common/ai-quota.util';
import { logSecurityEvent, validateAiBusinessIntent } from '../common/security.util';
import { resolveSriLankaLocation } from '../common/sri-lanka-geo.util';

function parseStrictHttpUrl(raw: unknown, label: string): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const parsed = sanitizeHttpUrl(s);
  if (!parsed) {
    throw new BadRequestException(`${label} must be a valid http(s) URL.`);
  }
  return parsed;
}

const DEFAULT_EXPORT_QUALIFYING_QUESTIONS = [
  'Sells natural/organic latex bedding?',
  'Mentions GOLS, GOTS, OEKO-TEX, or Eco-Institut?',
  'Business model (OEM / DTC Brand / Retailer / Hospitality)',
  'Price tier & product breadth',
];

const DEFAULT_RETAIL_QUALIFYING_QUESTIONS = [
  'Operates hotel, villa, resort, or furniture/bedding retail in Sri Lanka?',
  'Mentions eco-friendly, organic, or natural latex bedding?',
  'Business model (Hotel / Villa / Furniture Store / Mattress Retailer)',
  'Scale & tier (room count, branches, or luxury positioning)',
];

function sanitizeQualifyingQuestions(raw?: string[], isRetail = false): string[] {
  if (Array.isArray(raw)) {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const clean = String(item || '')
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, 160);
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= 6) break;
    }
    return out;
  }
  return isRetail ? [...DEFAULT_RETAIL_QUALIFYING_QUESTIONS] : [...DEFAULT_EXPORT_QUALIFYING_QUESTIONS];
}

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

function repairJsonString(src: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      out += ch;
      if (inString) escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString) {
      const code = ch.charCodeAt(0);
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      if (code < 0x20) {
        continue;
      }
    }
    out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

function tryParseJson(candidate: string): any | null {
  try {
    return JSON.parse(candidate);
  } catch {
    try {
      return JSON.parse(repairJsonString(candidate));
    } catch {
      return null;
    }
  }
}

function extractJsonFromAiText(raw: string): any {
  const stripped = String(raw || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const direct = tryParseJson(stripped);
  if (direct !== null) return direct;

  const objStart = stripped.indexOf('{');
  const objEnd = stripped.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    const sliced = tryParseJson(stripped.slice(objStart, objEnd + 1));
    if (sliced !== null) return sliced;
  }

  const arrStart = stripped.indexOf('[');
  const arrEnd = stripped.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) {
    const slicedArr = tryParseJson(stripped.slice(arrStart, arrEnd + 1));
    if (slicedArr !== null) return slicedArr;
  }

  // Salvage truncated "prospects" array if Gemini hit an output limit mid-item
  const prospectsKeyIdx = stripped.indexOf('"prospects"');
  if (objStart >= 0 && prospectsKeyIdx > objStart) {
    const arrOpenIdx = stripped.indexOf('[', prospectsKeyIdx);
    if (arrOpenIdx > prospectsKeyIdx) {
      let searchEnd = stripped.length;
      for (let attempt = 0; attempt < 5; attempt++) {
        const lastBrace = stripped.lastIndexOf('}', searchEnd - 1);
        if (lastBrace <= arrOpenIdx) break;
        const salvaged = tryParseJson(`${stripped.slice(objStart, lastBrace + 1)}]}`);
        if (salvaged && Array.isArray(salvaged.prospects) && salvaged.prospects.length > 0) {
          return salvaged;
        }
        searchEnd = lastBrace;
      }
    }
  }

  throw new Error('No JSON found in Gemini response');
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
  private aiResearchTableReady = false;
  private readonly promotingIds = new Set<number>();

  constructor(
    private readonly db: DbService,
    private readonly erpBridge: ErpBridgeService,
    private readonly config: ConfigService,
  ) {}

  private async ensureAiResearchTable() {
    if (this.aiResearchTableReady) return;
    await this.db.execute(
      `CREATE TABLE IF NOT EXISTS crm_company_ai_research (
         company_id INT NOT NULL PRIMARY KEY,
         icp_score INT NOT NULL DEFAULT 0,
         icp_tier VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
         research_json LONGTEXT NOT NULL,
         model VARCHAR(64) NULL,
         researched_by INT NULL,
         researched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
       )`,
    );
    this.aiResearchTableReady = true;
  }

  private async callGeminiGrounded(prompt: string): Promise<{
    parsed: any;
    sources: Array<{ title: string; url: string }>;
    model: string;
  }> {
    const apiKey =
      this.config.get<string>('GEMINI_API_KEY') || process.env.GEMINI_API_KEY || '';
    if (!apiKey.trim()) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }
    const model =
      this.config.get<string>('GEMINI_MODEL') ||
      process.env.GEMINI_MODEL ||
      'gemini-3.5-flash-lite';

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

    let rawText = '';
    let payload: any = null;
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 8192 },
        }),
      });

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        console.error('[Gemini Grounded] HTTP error:', resp.status, errBody.slice(0, 400));
        throw new BadRequestException(
          `Gemini AI request failed (${resp.status}). Please try again.`,
        );
      }

      payload = await resp.json();
      rawText =
        payload?.candidates?.[0]?.content?.parts
          ?.filter((p: any) => !p?.thought)
          ?.map((p: any) => p?.text || '')
          .join('')
          .trim() || '';
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      console.error('[Gemini Grounded] Fetch error:', err?.message || err);
      throw new BadRequestException('Failed to reach Gemini AI service. Please try again.');
    }

    let parsed: any;
    try {
      parsed = extractJsonFromAiText(rawText);
    } catch {
      const finishReason = payload?.candidates?.[0]?.finishReason || 'UNKNOWN';
      console.error(
        '[Gemini Grounded] Invalid JSON (finishReason=%s, len=%d): head=%s | tail=%s',
        finishReason,
        rawText.length,
        rawText.slice(0, 250),
        rawText.slice(-250),
      );
      throw new BadRequestException(
        'Gemini AI returned an unexpected response format. Please try again.',
      );
    }

    const chunks = payload?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const seenUrls = new Set<string>();
    const sources: Array<{ title: string; url: string }> = [];
    for (const ch of chunks) {
      const url = ch?.web?.uri;
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);
      sources.push({
        title: String(ch?.web?.title || url),
        url: String(url),
      });
      if (sources.length >= 6) break;
    }

    return { parsed, sources, model };
  }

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
        `(c.name LIKE ? OR c.city LIKE ? OR c.district LIKE ? OR c.province LIKE ? OR c.address LIKE ? OR c.customer_category LIKE ? OR c.brand_name LIKE ? OR c.country LIKE ? OR c.erp_customer_code LIKE ? OR EXISTS (SELECT 1 FROM crm_contacts ct WHERE ct.company_id = c.id AND ct.deleted_at IS NULL AND (ct.full_name LIKE ? OR ct.email LIKE ? OR ct.phone LIKE ? OR ct.whatsapp_number LIKE ?)))`,
      );
      params.push(q, q, q, q, q, q, q, q, q, q, q, q, q);
      matchedContactsSelect = `(SELECT GROUP_CONCAT(ct.full_name ORDER BY ct.id SEPARATOR ', ') FROM crm_contacts ct WHERE ct.company_id = c.id AND ct.deleted_at IS NULL AND (ct.full_name LIKE ? OR ct.email LIKE ? OR ct.phone LIKE ? OR ct.whatsapp_number LIKE ?)) AS matched_contacts`;
      selectParams.push(q, q, q, q);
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

    const provinces = splitCsv(query.province);
    if (provinces.length > 0) {
      clauses.push(`c.province IN (${provinces.map(() => '?').join(',')})`);
      params.push(...provinces);
    }

    const districts = splitCsv(query.district);
    if (districts.length > 0) {
      clauses.push(`c.district IN (${districts.map(() => '?').join(',')})`);
      params.push(...districts);
    }

    const cities = splitCsv(query.city);
    if (cities.length > 0) {
      clauses.push(`c.city IN (${cities.map(() => '?').join(',')})`);
      params.push(...cities);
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
          COALESCE((SELECT MAX(e.sent_at) FROM crm_emails e WHERE e.company_id = c.id AND ${emailPrivacySql(user, 'e')}), '1970-01-01 00:00:00'),
          COALESCE((SELECT MAX(a.created_at) FROM crm_activities a WHERE a.company_id = c.id), '1970-01-01 00:00:00')
        ), '1970-01-01 00:00:00') AS last_interacted_at,
        ((SELECT COUNT(*) FROM crm_emails e WHERE e.company_id = c.id AND ${emailPrivacySql(user, 'e')}) +
         (SELECT COUNT(*) FROM crm_activities a WHERE a.company_id = c.id)) AS interaction_count,
        ((SELECT COUNT(DISTINCT DATE(e.sent_at)) FROM crm_emails e WHERE e.company_id = c.id AND ${emailPrivacySql(user, 'e')}) +
         (SELECT COUNT(DISTINCT DATE(a.created_at)) FROM crm_activities a WHERE a.company_id = c.id
          AND NOT EXISTS (SELECT 1 FROM crm_emails e2 WHERE e2.company_id = c.id AND ${emailPrivacySql(user, 'e2')} AND DATE(e2.sent_at) = DATE(a.created_at)))) AS interactive_days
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

    const [contacts, opportunities, activities, access, emailCountRows, pinnedEmails, emailReps] =
      await Promise.all([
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
          `SELECT COUNT(*) AS cnt FROM crm_emails e WHERE e.company_id = ? AND ${emailPrivacySql(user, 'e')}`,
          [id],
        ),
        this.db.query<any[]>(
          `SELECT e.id, e.subject, e.snippet, e.sent_at, e.is_pinned, e.is_private,
                  COALESCE(u.full_name, 'Synced Mail') AS rep_name
           FROM crm_emails e
           LEFT JOIN crm_mail_accounts ma ON ma.id = e.mail_account_id
           LEFT JOIN crm_users u ON u.id = ma.user_id
           WHERE e.company_id = ? AND e.is_pinned = 1 AND ${emailPrivacySql(user, 'e')}
           ORDER BY e.sent_at DESC
           LIMIT 50`,
          [id],
        ),
        this.db.query<any[]>(
          `SELECT u.id AS rep_user_id,
                  COALESCE(u.full_name, 'Synced Mail') AS rep_name,
                  COUNT(*) AS cnt
           FROM crm_emails e
           LEFT JOIN crm_mail_accounts ma ON ma.id = e.mail_account_id
           LEFT JOIN crm_users u ON u.id = ma.user_id
           WHERE e.company_id = ? AND ${emailPrivacySql(user, 'e')}
           GROUP BY u.id, COALESCE(u.full_name, 'Synced Mail')
           ORDER BY cnt DESC`,
          [id],
        ),
      ]);

    return {
      company,
      contacts,
      opportunities,
      activities,
      access,
      email_count: Number(emailCountRows?.[0]?.cnt || 0),
      pinned_emails: pinnedEmails || [],
      email_reps: (emailReps || []).map((r) => ({
        rep_user_id: r.rep_user_id ? Number(r.rep_user_id) : null,
        rep_name: String(r.rep_name || 'Synced Mail'),
        count: Number(r.cnt || 0),
      })),
      emails: [],
    };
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
    if (query.ownerRepId) {
      const ownerId = Number(query.ownerRepId);
      clauses.push('(c.sales_person_id = ? OR c.account_holder_id = ?)');
      params.push(ownerId, ownerId);
    } else if (query.repId) {
      clauses.push('ma.user_id = ?');
      params.push(Number(query.repId));
    } else if (query.repName) {
      if (query.repName === 'Synced Mail') {
        clauses.push('u.full_name IS NULL');
      } else {
        clauses.push('u.full_name = ?');
        params.push(query.repName);
      }
    }
    if (query.onlyPinned === 'true') {
      clauses.push('e.is_pinned = 1');
    }
    if (query.onlyAttachments === 'true') {
      clauses.push('e.has_attachments = 1');
    }
    if (query.onlyUnanswered === 'true') {
      const minAgeHours = query.minAgeHours ? Math.max(0, Number(query.minAgeHours)) : 0;
      const windowDays = query.windowDays ? Math.max(0, Number(query.windowDays)) : 0;
      const ageClause = minAgeHours > 0 ? 'AND e_last.sent_at <= DATE_SUB(NOW(), INTERVAL ? HOUR)' : '';
      const windowClause = windowDays > 0 ? 'AND e_last.sent_at >= DATE_SUB(NOW(), INTERVAL ? DAY)' : '';
      clauses.push(`EXISTS (
        SELECT 1 FROM crm_emails e_last
        WHERE e_last.company_id = e.company_id
          AND e_last.thread_key = e.thread_key
          AND ${emailPrivacySql(user, 'e_last')}
          AND e_last.direction = 'INBOUND'
          ${ageClause}
          ${windowClause}
          AND NOT EXISTS (
            SELECT 1 FROM crm_emails e_newer
            WHERE e_newer.company_id = e.company_id
              AND e_newer.thread_key = e.thread_key
              AND ${emailPrivacySql(user, 'e_newer')}
              AND (e_newer.sent_at > e_last.sent_at OR (e_newer.sent_at = e_last.sent_at AND e_newer.id > e_last.id))
          )
      )`);
      if (minAgeHours > 0) params.push(minAgeHours);
      if (windowDays > 0) params.push(windowDays);
    }
    if (query.search) {
      const q = `%${query.search.trim()}%`;
      clauses.push(
        '(e.subject LIKE ? OR e.snippet LIKE ? OR e.body_text LIKE ? OR c.name LIKE ? OR e.from_email LIKE ?)',
      );
      params.push(q, q, q, q, q);
    }

    clauses.push(emailPrivacySql(user, 'e'));

    const isPaginated = query.paginated === 'true';
    const limit = Math.max(
      1,
      Math.min(200, Math.floor(Number(query.limit) || (isPaginated ? 50 : 500))),
    );
    const offset = Math.max(0, Math.floor(Number(query.offset) || 0));

    const whereSql = clauses.join(' AND ');

    const [emails, countRows] = await Promise.all([
      this.db.query<any[]>(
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
         WHERE ${whereSql}
         ORDER BY e.sent_at DESC
         LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      isPaginated
        ? this.db.query<any[]>(
            `SELECT COUNT(*) AS total
             FROM crm_emails e
             INNER JOIN crm_companies c ON c.id = e.company_id
             LEFT JOIN crm_mail_accounts ma ON ma.id = e.mail_account_id
             LEFT JOIN crm_users u ON u.id = ma.user_id
             WHERE ${whereSql}`,
            params,
          )
        : Promise.resolve(null),
    ]);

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

    const enriched = emails.map((e) => ({
      ...e,
      attachments: attachmentsByEmail.get(Number(e.id)) || [],
    }));

    if (isPaginated) {
      const total = Number(countRows?.[0]?.total || 0);
      return {
        items: enriched,
        total,
        limit,
        offset,
        hasMore: offset + enriched.length < total,
        nextOffset: offset + enriched.length,
      };
    }

    return enriched;
  }

  async listOptions(user: CrmAuthUser, division?: number | null) {
    const vis = buildCompanyVisibilityWhere(user, 'c', division);
    return this.db.query<any[]>(
      `SELECT c.id, c.name, c.country, c.region, c.customer_type
       FROM crm_companies c
       WHERE ${vis.sql}
       ORDER BY c.name ASC
       LIMIT 5000`,
      vis.params,
    );
  }

  private async assertUniqueEmailDomains(
    rawDomains: string | null | undefined,
    _erpCompanyId: number,
    excludeCompanyId?: number,
  ) {
    const targetDomains = splitCsv(rawDomains).map((d) => d.toLowerCase());
    if (targetDomains.length === 0) return;

    const params: any[] = [];
    let excludeSql = '';
    if (excludeCompanyId) {
      excludeSql = 'AND id <> ?';
      params.push(excludeCompanyId);
    }

    const existing = await this.db.query<any[]>(
      `SELECT id, name, email_domains
       FROM crm_companies
       WHERE deleted_at IS NULL ${excludeSql}
         AND email_domains IS NOT NULL AND TRIM(email_domains) <> ''`,
      params,
    );

    const targetSet = new Set(targetDomains);
    for (const row of existing || []) {
      for (const dom of splitCsv(row.email_domains)) {
        const lower = dom.toLowerCase();
        if (targetSet.has(lower)) {
          throw new BadRequestException(
            `Domain "${lower}" is already assigned to another company in the CRM.`,
          );
        }
      }
    }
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
    await this.assertUniqueEmailDomains(emailDomains, erpCompanyId);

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
    const accountKind: 'BUSINESS' | 'INDIVIDUAL' =
      String(body?.account_kind || '').toUpperCase() === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'BUSINESS';
    const slLoc =
      erpCompanyId === 7 || country === 'Sri Lanka'
        ? resolveSriLankaLocation(body?.city, body?.address)
        : { city: body?.city || null, district: null, province: null };
    const finalCity = body?.city ? String(body.city).trim() : slLoc.city;
    const finalDistrict = body?.district ? String(body.district).trim() : slLoc.district;
    const finalProvince = body?.province ? String(body.province).trim() : slLoc.province;
    const companyWebsite = parseStrictHttpUrl(body?.website, 'Website');
    const companyLinkedin = parseStrictHttpUrl(body?.linkedin, 'LinkedIn');
    const customerCategory = body?.customer_category ? String(body.customer_category).trim().slice(0, 150) : null;
    const brandName = body?.brand_name ? String(body.brand_name).trim().slice(0, 150) : null;
    const salesPersonId = body?.sales_person_id ? Number(body.sales_person_id) : user.id;
    const accountHolderId = body?.account_holder_id ? Number(body.account_holder_id) : null;
    const teamId = body?.team_id ? Number(body.team_id) : user.teamIds[0] || null;

    return this.db.transaction(async (conn) => {
      const [res]: any = await conn.execute(
        `INSERT INTO crm_companies
          (erp_company_id, name, normalized_name, customer_type, account_kind, customer_category, brand_name,
           address, city, district, province, country, region, subregion,
           website, linkedin, email_domains, sales_person_id, account_holder_id, team_id, visibility, lead_source, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          erpCompanyId,
          name,
          normalized,
          customerType,
          accountKind,
          customerCategory,
          brandName,
          body?.address || null,
          finalCity || null,
          finalDistrict || null,
          finalProvince || null,
          country,
          region,
          subregion,
          companyWebsite,
          companyLinkedin,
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

      // Contact Persons on creation (supports multiple contacts + legacy primary_contact + INDIVIDUAL person account)
      const incomingContacts: any[] = Array.isArray(body?.contacts) && body.contacts.length > 0
        ? body.contacts
        : body?.primary_contact?.full_name
          ? [{ ...body.primary_contact, role_tag: 'PRIMARY' }]
          : accountKind === 'INDIVIDUAL' && (body?.email || body?.phone)
            ? [
                {
                  full_name: name,
                  role_tag: 'PRIMARY',
                  email: body?.email || '',
                  phone: body?.phone || '',
                },
              ]
            : [];

      const incomingEmails = Array.from(
        new Set(
          incomingContacts
            .filter((pc) => String(pc?.full_name || '').trim())
            .map((pc) => (pc?.email ? String(pc.email).trim().toLowerCase() : ''))
            .filter(Boolean),
        ),
      );
      if (incomingEmails.length > 0) {
        const [dupEmailRows] = await conn.query<any[]>(
          `SELECT LOWER(TRIM(email)) AS email
           FROM crm_contacts
           WHERE deleted_at IS NULL AND LOWER(TRIM(email)) IN (${incomingEmails.map(() => '?').join(',')})
           LIMIT 1`,
          incomingEmails,
        );
        if (dupEmailRows?.[0]) {
          throw new BadRequestException(
            `Email "${dupEmailRows[0].email}" is already registered in the CRM. If it belongs to an existing unattached lead, edit that contact to attach it to this company.`,
          );
        }
      }

      for (let i = 0; i < incomingContacts.length; i++) {
        const pc = incomingContacts[i];
        const fullName = String(pc?.full_name || '').trim();
        if (!fullName) continue;
        const em = pc?.email ? String(pc.email).trim().toLowerCase() : null;
        const ph = pc?.phone ? String(pc.phone).trim() : null;
        const wa = pc?.whatsapp_number ? String(pc.whatsapp_number).trim() : null;
        const li = parseStrictHttpUrl(pc?.linkedin, `LinkedIn for "${fullName}"`);
        if (!em && !ph && !wa) {
          throw new BadRequestException(
            `Contact "${fullName}" requires either an email address, phone number, or WhatsApp number.`,
          );
        }
        await conn.execute(
          `INSERT INTO crm_contacts
            (company_id, erp_company_id, full_name, title, role_tag, email, phone, whatsapp_number, linkedin, country, region, owner_id, team_id, visibility)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            companyId,
            erpCompanyId,
            fullName,
            pc?.title || null,
            pc?.role_tag || (i === 0 ? 'PRIMARY' : 'OTHER'),
            em,
            ph,
            wa,
            li,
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
    const detail = await this.getOne(user, id);

    const fields: string[] = [];
    const params: any[] = [];

    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) throw new BadRequestException('Company name cannot be empty.');
      fields.push('name = ?', 'normalized_name = ?');
      params.push(name, normalizeCompanyName(name));
    }
    const enumRules: Record<string, string[]> = {
      customer_type: ['POTENTIAL', 'SAMPLE', 'CURRENT', 'INACTIVE', 'CLOSED'],
      account_kind: ['BUSINESS', 'INDIVIDUAL'],
      visibility: ['ALL', 'TEAM', 'PRIVATE'],
    };
    for (const [col, allowed] of Object.entries(enumRules)) {
      if (body[col] !== undefined) {
        const cleaned = String(body[col] ?? '').trim().toUpperCase();
        if (!allowed.includes(cleaned)) {
          throw new BadRequestException(`Invalid ${col}: must be one of ${allowed.join(', ')}.`);
        }
        fields.push(`${col} = ?`);
        params.push(cleaned);
      }
    }
    for (const col of [
      'customer_category',
      'brand_name',
      'address',
      'city',
      'district',
      'province',
      'country',
      'region',
      'subregion',
      'lead_source',
      'notes',
    ]) {
      if (body[col] !== undefined) {
        fields.push(`${col} = ?`);
        params.push(body[col] === '' ? null : body[col]);
      }
    }
    if (body.website !== undefined) {
      fields.push('website = ?');
      params.push(parseStrictHttpUrl(body.website, 'Website'));
    }
    if (body.linkedin !== undefined) {
      fields.push('linkedin = ?');
      params.push(parseStrictHttpUrl(body.linkedin, 'LinkedIn'));
    }
    if (
      body.city !== undefined &&
      body.district === undefined &&
      (Number(detail?.company?.erp_company_id) === 7 || detail?.company?.country === 'Sri Lanka')
    ) {
      const slLoc = resolveSriLankaLocation(body.city, body.address ?? detail?.company?.address);
      fields.push('district = ?', 'province = ?');
      params.push(slLoc.district, slLoc.province);
    }
    if (body.email_domains !== undefined) {
      const { valid, blocked } = sanitizeEmailDomains(body.email_domains);
      if (blocked.length > 0) {
        throw new BadRequestException(`Blocked domain(s): ${blocked.join(', ')}`);
      }
      await this.assertUniqueEmailDomains(
        valid,
        Number(detail?.company?.erp_company_id ?? user.erp_company_id ?? 3),
        id,
      );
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
    const { company } = await this.getOne(user, id);
    await this.db.execute(`UPDATE crm_companies SET deleted_at = NOW() WHERE id = ?`, [id]);
    await logSecurityEvent(this.db, {
      eventType: 'COMPANY_DELETED',
      severity: 'WARNING',
      actorUserId: user.id,
      actorEmail: user.email,
      targetType: 'COMPANY',
      targetId: id,
      targetLabel: company?.name || `#${id}`,
    });
    return { ok: true, id };
  }

  private async filterAvailableEmailDomains(
    rawDomains: string | null | undefined,
    excludeCompanyIds: number[] = [],
  ): Promise<string> {
    const { valid } = sanitizeEmailDomains(rawDomains);
    const targetDomains = splitCsv(valid).map((d) => d.toLowerCase());
    if (targetDomains.length === 0) return '';

    const cleanExcludes = excludeCompanyIds.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const excludeSql =
      cleanExcludes.length > 0 ? `AND id NOT IN (${cleanExcludes.map(() => '?').join(',')})` : '';

    const existing = await this.db.query<any[]>(
      `SELECT email_domains
       FROM crm_companies
       WHERE deleted_at IS NULL ${excludeSql}
         AND email_domains IS NOT NULL AND TRIM(email_domains) <> ''`,
      cleanExcludes,
    );

    const taken = new Set<string>();
    for (const row of existing || []) {
      for (const dom of splitCsv(row.email_domains)) {
        taken.add(dom.toLowerCase());
      }
    }
    return targetDomains.filter((d) => !taken.has(d)).join(',');
  }

  private async isContactEmailTaken(email?: string | null): Promise<boolean> {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return false;
    const rows = await this.db.query<any[]>(
      `SELECT id FROM crm_contacts WHERE deleted_at IS NULL AND LOWER(TRIM(email)) = ? LIMIT 1`,
      [clean],
    );
    return Boolean(rows?.[0]);
  }

  async promote(user: CrmAuthUser, id: number, targetType: 'SAMPLE' | 'CURRENT') {
    if (!['SAMPLE', 'CURRENT'].includes(targetType)) {
      throw new BadRequestException('Promotion target must be SAMPLE or CURRENT.');
    }
    if (this.promotingIds.has(id)) {
      throw new BadRequestException('Promotion is already in progress for this company.');
    }

    this.promotingIds.add(id);
    try {
      const { company, contacts } = await this.getOne(user, id);
      if (company.customer_type === targetType && company.erp_customer_id) {
        return this.getOne(user, id);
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
    } finally {
      this.promotingIds.delete(id);
    }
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

    const [countryRows, userEmailRows] = await Promise.all([
      this.db.query<any[]>(`SELECT country, region, subregion FROM crm_countries`),
      this.db.query<any[]>(
        `SELECT LOWER(TRIM(email)) AS email FROM crm_users WHERE email IS NOT NULL AND email <> ''`,
      ),
    ]);
    const geoMap = new Map(
      countryRows.map((g) => [String(g.country).toLowerCase(), g]),
    );
    const crmUserEmails = new Set(
      (userEmailRows || []).map((u) => String(u.email || '').trim().toLowerCase()).filter(Boolean),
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

        const rawEmails = Array.from(
          new Set(
            String(erp.email || '')
              .split(/[;,\s]+/)
              .map((s) => s.trim().toLowerCase())
              .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)),
          ),
        );
        const parsedEmails = rawEmails.filter((em) => !isInternalStaffEmail(em, crmUserEmails));
        const { valid: parsedDomains } = sanitizeEmailDomains(parsedEmails.join(','));

        let companyId: number;
        if (existing?.[0]) {
          companyId = Number(existing[0].id);
          const mergedDomains = await this.filterAvailableEmailDomains(
            Array.from(
              new Set([...splitCsv(existing[0].email_domains), ...splitCsv(parsedDomains)]),
            ).join(','),
            [companyId],
          );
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
          const safeParsedDomains = await this.filterAvailableEmailDomains(parsedDomains);
          const inferredKind =
            div === 7 && /^(mr|mrs|ms|miss|dr|rev|prof|eng)\.?\s+/i.test(name)
              ? 'INDIVIDUAL'
              : 'BUSINESS';

          const slLoc =
            div === 7 || country === 'Sri Lanka'
              ? resolveSriLankaLocation(erp.city, fullAddr)
              : { city: erp.city || null, district: null, province: null };

          const res = await this.db.execute(
            `INSERT INTO crm_companies
              (erp_company_id, erp_customer_id, erp_customer_code, name, normalized_name, customer_type, account_kind,
               address, city, district, province, country, region, subregion, email_domains, team_id, visibility, lead_source, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'TEAM', 'ERP Sync', ?)`,
            [
              div,
              erpId,
              cscode,
              name,
              norm,
              customerType,
              inferredKind,
              fullAddr || null,
              slLoc.city || erp.city || null,
              slLoc.district,
              slLoc.province,
              country,
              region,
              subregion,
              safeParsedDomains || null,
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
          if (!(await this.isContactEmailTaken(em))) {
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

        const erpPhone = String(erp.tel || erp.mobile || '').trim().slice(0, 60);
        if (parsedEmails.length === 0 && erpPhone) {
          const existingPhone = await this.db.query<any[]>(
            `SELECT id FROM crm_contacts
             WHERE company_id = ? AND deleted_at IS NULL AND phone = ?
             LIMIT 1`,
            [companyId, erpPhone],
          );
          if (!existingPhone?.[0]) {
            const compRows = await this.db.query<any[]>(
              `SELECT team_id FROM crm_companies WHERE id = ? LIMIT 1`,
              [companyId],
            );
            const contactTeamId = compRows?.[0]?.team_id ? Number(compRows[0].team_id) : null;
            await this.db.execute(
              `INSERT INTO crm_contacts
                (company_id, erp_company_id, full_name, role_tag, email, phone, country, team_id, visibility)
               VALUES (?, ?, ?, 'PRIMARY', NULL, ?, ?, ?, 'TEAM')`,
              [companyId, div, name.slice(0, 200), erpPhone, erp.country || null, contactTeamId],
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

    const divFilter =
      user.role === 'SUPER_ADMIN'
        ? divisionInput === 3 || divisionInput === 7
          ? divisionInput
          : null
        : (user.erp_company_id ?? 3);

    const vis = buildCompanyVisibilityWhere(user, 'c', divFilter);
    const rows = await this.db.query<any[]>(
      `SELECT c.id, c.name, c.normalized_name, c.country, c.customer_type, c.email_domains, c.erp_customer_code,
              CASE WHEN (${vis.sql}) THEN 1 ELSE 0 END AS is_visible
       FROM crm_companies c
       WHERE c.deleted_at IS NULL ${divFilter ? 'AND c.erp_company_id = ?' : ''}`,
      divFilter ? [...vis.params, divFilter] : vis.params,
    );

    const stopWords = new Set(['ltd', 'limited', 'inc', 'llc', 'gmbh', 'pvt', 'co', 'corp', 'the']);
    const tokenize = (s: string) =>
      String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !stopWords.has(w));
    const inputTokens = tokenize(name);

    const matches: any[] = [];
    for (const r of rows) {
      const targetNorm = String(r.normalized_name || normalizeCompanyName(r.name));
      if (!targetNorm) continue;
      const maxLen = Math.max(normInput.length, targetNorm.length);
      const dist = levenshtein(normInput, targetNorm);
      const levScore = Math.round((1 - dist / maxLen) * 100);

      let substrScore = 0;
      if (
        normInput.length >= 4 &&
        (targetNorm.includes(normInput) || normInput.includes(targetNorm))
      ) {
        substrScore = Math.min(
          95,
          Math.round(78 + (Math.min(normInput.length, targetNorm.length) / maxLen) * 18),
        );
      }

      let tokenScore = 0;
      if (inputTokens.length > 0) {
        const targetTokens = new Set(tokenize(r.name));
        const shared = inputTokens.filter((t) => targetTokens.has(t)).length;
        const unionSize = new Set([...inputTokens, ...targetTokens]).size;
        if (shared > 0 && unionSize > 0) {
          tokenScore = Math.round((shared / unionSize) * 90);
        }
      }

      const similarity = Math.max(levScore, substrScore, tokenScore);
      if (similarity >= 65) {
        const confidence = similarity >= 85 ? 'HIGH' : similarity >= 75 ? 'MEDIUM' : 'LOW';
        if (Number(r.is_visible) === 1) {
          matches.push({
            id: Number(r.id),
            name: r.name,
            country: r.country,
            customer_type: r.customer_type,
            email_domains: r.email_domains,
            erp_customer_code: r.erp_customer_code,
            similarity,
            confidence,
            restricted: false,
          });
        } else {
          matches.push({
            id: null,
            name: 'Existing company (another team)',
            country: null,
            customer_type: null,
            email_domains: null,
            erp_customer_code: null,
            similarity,
            confidence,
            restricted: true,
          });
        }
      }
    }

    return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 6);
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
      `SELECT a.*, e.company_id, e.is_private
       FROM crm_email_attachments a
       INNER JOIN crm_emails e ON e.id = a.email_id
       WHERE a.id = ? LIMIT 1`,
      [attId],
    );
    const att = rows?.[0];
    if (!att || (att.is_private && !isAdminRole(user?.role))) {
      throw new NotFoundException('Attachment not found.');
    }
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
      `SELECT id, company_id, is_pinned, is_private FROM crm_emails WHERE id = ? LIMIT 1`,
      [emailId],
    );
    const email = rows?.[0];
    if (!email || (email.is_private && !isAdminRole(user?.role))) {
      throw new NotFoundException('Email not found.');
    }
    if (email.company_id) {
      await this.getOne(user, Number(email.company_id));
    }
    const nextPinned = email.is_pinned ? 0 : 1;
    await this.db.execute(`UPDATE crm_emails SET is_pinned = ? WHERE id = ?`, [nextPinned, emailId]);
    return { id: emailId, is_pinned: nextPinned };
  }

  async setEmailPrivacy(user: CrmAuthUser, emailId: number, isPrivate: boolean) {
    const rows = await this.db.query<any[]>(
      `SELECT id, company_id FROM crm_emails WHERE id = ? LIMIT 1`,
      [emailId],
    );
    const email = rows?.[0];
    if (!email) throw new NotFoundException('Email not found.');
    if (email.company_id) {
      await this.getOne(user, Number(email.company_id));
    }
    const nextVal = isPrivate ? 1 : 0;
    await this.db.execute(`UPDATE crm_emails SET is_private = ? WHERE id = ?`, [nextVal, emailId]);
    await logSecurityEvent(this.db, {
      eventType: 'EMAIL_PRIVACY_CHANGED',
      severity: 'INFO',
      actorUserId: user.id,
      actorEmail: user.email,
      targetType: 'EMAIL',
      targetId: emailId,
      details: { is_private: nextVal, company_id: email.company_id },
    });
    return { id: emailId, is_private: nextVal };
  }

  async setThreadPrivacy(
    user: CrmAuthUser,
    companyId: number,
    threadKey: string,
    isPrivate: boolean,
  ) {
    const cleanKey = String(threadKey || '').trim();
    if (!Number.isFinite(companyId) || companyId <= 0 || !cleanKey) {
      throw new BadRequestException('company_id and thread_key are required.');
    }
    await this.getOne(user, companyId);
    const nextVal = isPrivate ? 1 : 0;
    const res: any = await this.db.execute(
      `UPDATE crm_emails SET is_private = ? WHERE company_id = ? AND thread_key = ?`,
      [nextVal, companyId, cleanKey],
    );
    await logSecurityEvent(this.db, {
      eventType: 'EMAIL_PRIVACY_CHANGED',
      severity: 'INFO',
      actorUserId: user.id,
      actorEmail: user.email,
      targetType: 'THREAD',
      targetId: companyId,
      targetLabel: cleanKey,
      details: { is_private: nextVal, updated: Number(res?.affectedRows || 0) },
    });
    return {
      company_id: companyId,
      thread_key: cleanKey,
      is_private: nextVal,
      updated: Number(res?.affectedRows || 0),
    };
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

    const mergedDomains = await this.filterAvailableEmailDomains(
      [...splitCsv(tgt.email_domains), ...splitCsv(src.email_domains)].join(','),
      [sourceId, targetId],
    );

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

      await logSecurityEvent(this.db, {
        eventType: 'COMPANY_MERGED',
        severity: 'WARNING',
        actorUserId: user.id,
        actorEmail: user.email,
        targetType: 'COMPANY',
        targetId,
        targetLabel: `${src.name} -> ${tgt.name}`,
        details: { source_id: sourceId, target_id: targetId },
      });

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
        const safeDomains = await this.filterAvailableEmailDomains(domains);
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
            safeDomains || null,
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

        if (email && (await this.isContactEmailTaken(email))) continue;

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
    let isStaffEmail = false;
    if (email) {
      if (isInternalStaffEmail(email)) {
        isStaffEmail = true;
      } else {
        const userRows = await this.db.query<any[]>(
          `SELECT 1 FROM crm_users WHERE LOWER(TRIM(email)) = ? LIMIT 1`,
          [email],
        );
        isStaffEmail = Boolean(userRows?.[0]);
      }
    }
    const contactEmail = isStaffEmail ? null : email;
    const domain =
      contactEmail &&
      contactEmail.includes('@') &&
      !['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com'].includes(contactEmail.split('@')[1])
        ? contactEmail.split('@')[1]
        : null;

    let crmCompanyId: number;
    let action: 'created' | 'updated';

    if (existing?.[0]) {
      const row = existing[0];
      crmCompanyId = Number(row.id);
      const nextType = row.customer_type === 'CURRENT' ? 'CURRENT' : targetType;
      const safeDomain = domain
        ? (await this.filterAvailableEmailDomains(domain, [crmCompanyId])) || null
        : null;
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
          safeDomain,
          nextType,
          nextType,
          crmCompanyId,
        ],
      );
      action = 'updated';
    } else {
      const defaultTeamId = await this.resolveDefaultTeamId(erpCompanyId, region, country);
      const safeDomain = domain
        ? (await this.filterAvailableEmailDomains(domain)) || null
        : null;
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
          safeDomain,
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

    if (contactEmail || phone) {
      const emailTaken = contactEmail ? await this.isContactEmailTaken(contactEmail) : false;
      const dupCt =
        !emailTaken && phone
          ? await this.db.query<any[]>(
              `SELECT id FROM crm_contacts
               WHERE company_id = ? AND deleted_at IS NULL AND phone = ?
               LIMIT 1`,
              [crmCompanyId, phone],
            )
          : [];
      if (!emailTaken && !dupCt?.[0]) {
        const compRows = await this.db.query<any[]>(
          `SELECT team_id FROM crm_companies WHERE id = ? LIMIT 1`,
          [crmCompanyId],
        );
        const contactTeamId = compRows?.[0]?.team_id ? Number(compRows[0].team_id) : null;
        await this.db.execute(
          `INSERT INTO crm_contacts
            (company_id, erp_company_id, full_name, role_tag, email, phone, country, region, team_id, visibility)
           VALUES (?, ?, ?, 'PRIMARY', ?, ?, ?, ?, ?, 'TEAM')`,
          [crmCompanyId, erpCompanyId, name, contactEmail, phone, country, region, contactTeamId],
        );
      }
    }

    return { ok: true, action, crmCompanyId, customer_type: targetType };
  }

  async summarizeCompanyEmails(
    user: CrmAuthUser,
    companyId: number,
    rawCount?: number,
    rawMode?: string,
    rawEmailIds?: number[],
  ) {
    if (!Number.isFinite(companyId) || companyId <= 0) {
      throw new BadRequestException('Invalid company ID.');
    }
    const mode: 'short' | 'detailed' = rawMode === 'detailed' ? 'detailed' : 'short';
    const selectedIds = Array.isArray(rawEmailIds)
      ? Array.from(
          new Set(rawEmailIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)),
        ).slice(0, 60)
      : [];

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

    const privacySql = emailPrivacySql(user, 'e');
    const whereClause =
      selectedIds.length > 0
        ? `e.company_id = ? AND ${privacySql} AND e.id IN (${selectedIds.map(() => '?').join(',')})`
        : `e.company_id = ? AND ${privacySql}`;
    const queryParams = selectedIds.length > 0 ? [companyId, ...selectedIds] : [companyId];
    const limitClause = selectedIds.length > 0 ? '' : `LIMIT ${count}`;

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
       WHERE ${whereClause}
       ORDER BY e.sent_at DESC
       ${limitClause}`,
      queryParams,
    );

    if (!recentEmails || recentEmails.length === 0) {
      return {
        company_id: companyId,
        company_name: company.name,
        emails_analyzed: 0,
        inbound_count: 0,
        outbound_count: 0,
        date_range: null,
        mode,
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

    const selectionNote =
      selectedIds.length > 0
        ? `These ${chronological.length} email(s) come from selected conversation threads (e.g. pricing, samples, orders) — weave them together into one cohesive customer story.`
        : `Analyze the last ${chronological.length} email(s) with customer "${company.name}" (${company.country || 'Unknown country'}, Type: ${company.customer_type}).`;

    const prompt =
      mode === 'detailed'
        ? [
            `You are a B2B export sales assistant for Earthfoam (natural latex foam & bedding manufacturer).`,
            selectionNote,
            `Stats: ${inboundCount} inbound (from customer), ${outboundCount} outbound (from Earthfoam).`,
            `Provide a thorough, well-structured B2B account summary covering all important commercial & technical details.`,
            ``,
            `Return ONLY valid JSON matching this exact schema:`,
            `{`,
            `  "overview": "3-4 sentence comprehensive executive summary of the conversation history, current status, and commercial context.",`,
            `  "key_points": ["5 to 8 specific, detailed bullets covering pricing/quotes, product specs, dimensions/densities, MOQ/quantities, samples, shipping/lead times, objections, and open questions."],`,
            `  "reply_status": {`,
            `    "has_customer_reply": boolean,`,
            `    "last_sender": "CUSTOMER" | "EARTHFOAM",`,
            `    "status_label": "Customer Replied" | "Awaiting Reply" | "Active Thread" | "No Reply Yet",`,
            `    "detail": "1-2 sentences explaining who wrote last, when/what they responded to, and any unanswered questions."`,
            `  },`,
            `  "sentiment": {`,
            `    "label": "POSITIVE" | "NEUTRAL" | "CAUTIOUS" | "NEGATIVE",`,
            `    "reason": "1-2 sentences explaining the customer's tone, engagement level, and buying signals or concerns."`,
            `  },`,
            `  "next_steps": ["3 to 4 concrete, specific follow-up actions for the sales rep."],`,
            `  "followup_draft": "Thorough, natural, professional follow-up email body (no subject line) addressing open points."`,
            `}`,
            ``,
            `EMAILS (oldest to newest):`,
            emailTranscript,
          ].join('\n')
        : [
            `You are a B2B export sales assistant for Earthfoam (natural latex foam & bedding manufacturer).`,
            `Analyze the last ${chronological.length} email(s) with customer "${company.name}" (${company.country || 'Unknown country'}, Type: ${company.customer_type}).`,
            `Stats: ${inboundCount} inbound (from customer), ${outboundCount} outbound (from Earthfoam).`,
            `IMPORTANT: Be extremely concise and scannable. Sales reps must be able to read the entire summary in 5 seconds. Never repeat email prose.`,
            ``,
            `Return ONLY valid JSON matching this exact schema:`,
            `{`,
            `  "overview": "1-2 short sentences (max 35 words) summarizing the current status.",`,
            `  "key_points": ["Max 3-4 ultra-short bullets (max 12 words each) — only key facts: product, price, qty, sample, timeline, issue."],`,
            `  "reply_status": {`,
            `    "has_customer_reply": boolean,`,
            `    "last_sender": "CUSTOMER" | "EARTHFOAM",`,
            `    "status_label": "Customer Replied" | "Awaiting Reply" | "Active Thread" | "No Reply Yet",`,
            `    "detail": "Max 12 words stating who wrote last and if customer replied."`,
            `  },`,
            `  "sentiment": {`,
            `    "label": "POSITIVE" | "NEUTRAL" | "CAUTIOUS" | "NEGATIVE",`,
            `    "reason": "Max 10 words explaining customer tone/interest."`,
            `  },`,
            `  "next_steps": ["Max 2 short action items (max 10 words each)."],`,
            `  "followup_draft": "Brief 3-4 sentence professional follow-up email body (no subject line)."`,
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
      mode,
      model,
      summary: parsed,
    };
  }

  async getCompanyAiResearch(user: CrmAuthUser, companyId: number) {
    if (!Number.isFinite(companyId) || companyId <= 0) {
      throw new BadRequestException('Invalid company ID.');
    }
    const vis = buildCompanyVisibilityWhere(user, 'c', null);
    const compRows = await this.db.query<any[]>(
      `SELECT c.id FROM crm_companies c WHERE c.id = ? AND ${vis.sql} LIMIT 1`,
      [companyId, ...vis.params],
    );
    if (!compRows?.[0]) {
      throw new NotFoundException('Company not found or access denied.');
    }

    await this.ensureAiResearchTable();
    const rows = await this.db.query<any[]>(
      `SELECT company_id, icp_score, icp_tier, research_json, model, researched_at
       FROM crm_company_ai_research
       WHERE company_id = ?
       LIMIT 1`,
      [companyId],
    );
    const row = rows?.[0];
    if (!row) {
      return { cached: false, company_id: companyId, research: null };
    }
    let parsed: any = null;
    try {
      parsed = JSON.parse(row.research_json);
    } catch {
      return { cached: false, company_id: companyId, research: null };
    }
    return {
      cached: true,
      company_id: companyId,
      icp_score: Number(row.icp_score || 0),
      icp_tier: String(row.icp_tier || 'MEDIUM'),
      model: row.model,
      researched_at: row.researched_at,
      research: parsed,
    };
  }

  async researchCompanyWithAi(
    user: CrmAuthUser,
    companyId: number,
    refresh = false,
    qualifyingQuestions?: string[],
  ) {
    if (!Number.isFinite(companyId) || companyId <= 0) {
      throw new BadRequestException('Invalid company ID.');
    }
    const vis = buildCompanyVisibilityWhere(user, 'c', null);
    const compRows = await this.db.query<any[]>(
      `SELECT c.id, c.erp_company_id, c.name, c.country, c.city, c.website, c.email_domains, c.customer_type, c.customer_category, c.brand_name, c.notes
       FROM crm_companies c
       WHERE c.id = ? AND ${vis.sql}
       LIMIT 1`,
      [companyId, ...vis.params],
    );
    const company = compRows?.[0];
    if (!company) {
      throw new NotFoundException('Company not found or access denied.');
    }

    await this.ensureAiResearchTable();

    if (!refresh) {
      const existing = await this.getCompanyAiResearch(user, companyId);
      if (existing.cached && existing.research) {
        return existing;
      }
    }

    const isRetail = Number(company.erp_company_id) === 7;
    const questions = sanitizeQualifyingQuestions(qualifyingQuestions, isRetail);
    const qualifyingSchemaBlock =
      questions.length > 0
        ? [
            `  "qualifying_answers": [`,
            ...questions.map(
              (q, i) =>
                `    { "question": ${JSON.stringify(q)}, "status": "YES" | "NO" | "UNKNOWN", "answer": "Short verified answer or Not found", "evidence_url": "https://... or null" }${i < questions.length - 1 ? ',' : ''}`,
            ),
            `  ],`,
          ].join('\n')
        : `  "qualifying_answers": [],`;

    const prompt = [
      isRetail
        ? `You are a B2B & hospitality sales intelligence researcher for Earthfoam Sri Lanka (manufacturer of natural & GOLS-certified organic latex mattresses, toppers, pillows, and cushions for hotels, villas, furniture stores, and retail buyers in Sri Lanka).`
        : `You are a B2B export sales intelligence researcher for Earthfoam (Sri Lankan manufacturer of GOLS-certified organic & natural latex foam cores, sheets, mattress toppers, and pillows sold to mattress/bedding brands, OEMs, and retailers worldwide).`,
      `Use Google Search to research this company:`,
      `- Name: "${company.name}"`,
      company.country ? `- Country: ${company.country}` : '',
      company.city ? `- City: ${company.city}` : '',
      company.website ? `- Website: ${company.website}` : '',
      company.email_domains ? `- Email domain(s): ${company.email_domains}` : '',
      company.customer_category ? `- Category: ${company.customer_category}` : '',
      company.brand_name ? `- Brand: ${company.brand_name}` : '',
      company.customer_type ? `- CRM Stage: ${company.customer_type}` : '',
      company.notes ? `- CRM Notes: ${String(company.notes).slice(0, 300)}` : '',
      ``,
      `Rules:`,
      `- Never guess or invent facts. For qualifying_answers, if you cannot verify a fact on a real page, set status to "UNKNOWN" and answer to "Not found", with evidence_url null.`,
      `- Return ONLY valid JSON (no markdown fences, no commentary) matching this exact schema:`,
      `{`,
      `  "icp_score": 0 to 100 integer representing how well they fit Earthfoam as a B2B buyer of latex foam/toppers/pillows/cores,`,
      `  "icp_tier": "HIGH" | "MEDIUM" | "LOW",`,
      `  "icp_reason": "1 concise sentence explaining why they fit (or don't fit) Earthfoam.",`,
      `  "company_summary": "2 concise sentences summarizing who they are and their market.",`,
      `  "business_model": "e.g. DTC Mattress Brand / Mattress Manufacturer / Bedding Retailer / Hotel or Villa Group / Furniture Store",`,
      `  "products_sold": ["3 to 6 concise product categories they sell"],`,
      `  "latex_organic_signals": "1 concise sentence on whether they already sell natural latex, organic, or GOLS/GOTS bedding.",`,
      qualifyingSchemaBlock,
      `  "recommended_earthfoam_products": ["2 to 4 Earthfoam products to pitch: e.g. GOLS Organic Latex Cores, Natural Latex Toppers, Latex Sheets, Contour/Shredded Pillows"],`,
      `  "pitch_angle": "1-2 concise sentences on the best B2B pitch angle for Earthfoam.",`,
      `  "suggested_subject": "Concise 5-8 word B2B email subject line tailored to them.",`,
      `  "suggested_outreach_draft": "Short 4-5 sentence professional B2B outreach email body (no subject line) tailored to their products/certifications.",`,
      `  "suggested_whatsapp_draft": "Short 2-3 sentence friendly WhatsApp intro message referencing their business and how Earthfoam can supply natural latex mattresses/toppers/pillows."`,
      `}`,
    ]
      .filter(Boolean)
      .join('\n');

    const quotaSlot = await reserveDailyTextAiQuota(this.db, user, 'COMPANY_RESEARCH', String(companyId));
    let researchRes: { parsed: any; sources: any[]; model: string };
    try {
      researchRes = await this.callGeminiGrounded(prompt);
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }
    const { parsed, sources, model } = researchRes;

    const score = Math.max(0, Math.min(100, Math.round(Number(parsed?.icp_score) || 0)));
    const rawTier = String(parsed?.icp_tier || '').toUpperCase();
    const icpTier =
      rawTier === 'HIGH' || rawTier === 'MEDIUM' || rawTier === 'LOW'
        ? rawTier
        : score >= 75
          ? 'HIGH'
          : score >= 45
            ? 'MEDIUM'
            : 'LOW';

    const qualifyingAnswers = Array.isArray(parsed?.qualifying_answers)
      ? parsed.qualifying_answers.slice(0, 6).map((q: any) => {
          const st = String(q?.status || 'UNKNOWN').toUpperCase();
          return {
            question: String(q?.question || '').slice(0, 200),
            status: st === 'YES' || st === 'NO' ? st : 'UNKNOWN',
            answer: String(q?.answer || 'Not found').slice(0, 300),
            evidence_url: sanitizeHttpUrl(q?.evidence_url),
          };
        })
      : [];

    const research = {
      icp_score: score,
      icp_tier: icpTier,
      icp_reason: String(parsed?.icp_reason || ''),
      company_summary: String(parsed?.company_summary || ''),
      business_model: String(parsed?.business_model || 'B2B Prospect'),
      products_sold: Array.isArray(parsed?.products_sold) ? parsed.products_sold.slice(0, 8) : [],
      latex_organic_signals: String(parsed?.latex_organic_signals || ''),
      qualifying_answers: qualifyingAnswers,
      recommended_earthfoam_products: Array.isArray(parsed?.recommended_earthfoam_products)
        ? parsed.recommended_earthfoam_products.slice(0, 6)
        : [],
      pitch_angle: String(parsed?.pitch_angle || ''),
      suggested_subject: String(parsed?.suggested_subject || ''),
      suggested_outreach_draft: String(parsed?.suggested_outreach_draft || ''),
      suggested_whatsapp_draft: String(parsed?.suggested_whatsapp_draft || ''),
      sources,
    };

    await this.db.execute(
      `INSERT INTO crm_company_ai_research
         (company_id, icp_score, icp_tier, research_json, model, researched_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         icp_score = VALUES(icp_score),
         icp_tier = VALUES(icp_tier),
         research_json = VALUES(research_json),
         model = VALUES(model),
         researched_by = VALUES(researched_by),
         researched_at = CURRENT_TIMESTAMP`,
      [companyId, score, icpTier, JSON.stringify(research), model, user.id],
    );

    return {
      cached: false,
      company_id: companyId,
      icp_score: score,
      icp_tier: icpTier,
      model,
      researched_at: new Date().toISOString(),
      research,
    };
  }

  async updateCompanyQualifyingAnswers(
    user: CrmAuthUser,
    companyId: number,
    body: { qualifying_answers: any[] },
  ) {
    if (!Number.isFinite(companyId) || companyId <= 0) {
      throw new BadRequestException('Invalid company ID.');
    }
    const vis = buildCompanyVisibilityWhere(user, 'c', null);
    const compRows = await this.db.query<any[]>(
      `SELECT c.id FROM crm_companies c WHERE c.id = ? AND ${vis.sql} LIMIT 1`,
      [companyId, ...vis.params],
    );
    if (!compRows?.[0]) {
      throw new NotFoundException('Company not found or access denied.');
    }
    await this.ensureAiResearchTable();

    const rows = await this.db.query<any[]>(
      `SELECT icp_score, icp_tier, research_json, model, researched_at
       FROM crm_company_ai_research
       WHERE company_id = ?
       LIMIT 1`,
      [companyId],
    );
    const existingRow = rows?.[0];
    let researchObj: any = {};
    if (existingRow?.research_json) {
      try {
        researchObj = JSON.parse(existingRow.research_json);
      } catch {
        researchObj = {};
      }
    }

    const sanitized = (Array.isArray(body?.qualifying_answers) ? body.qualifying_answers : [])
      .slice(0, 8)
      .map((q: any) => {
        const st = String(q?.status || 'UNKNOWN').trim().toUpperCase();
        return {
          question: String(q?.question || '').trim().slice(0, 200),
          status: st === 'YES' || st === 'NO' ? st : 'UNKNOWN',
          answer: String(q?.answer || 'Not found').trim().slice(0, 300) || 'Not found',
          evidence_url: sanitizeHttpUrl(q?.evidence_url),
          verified_by_user: Boolean(q?.verified_by_user),
        };
      })
      .filter((q: any) => q.question);

    researchObj.qualifying_answers = sanitized;

    await this.db.execute(
      `INSERT INTO crm_company_ai_research
         (company_id, icp_score, icp_tier, research_json, model, researched_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         research_json = VALUES(research_json),
         researched_by = VALUES(researched_by),
         researched_at = CURRENT_TIMESTAMP`,
      [
        companyId,
        Number(existingRow?.icp_score || 0),
        String(existingRow?.icp_tier || 'MEDIUM'),
        JSON.stringify(researchObj),
        existingRow?.model || 'manual',
        user.id,
      ],
    );

    return {
      cached: true,
      company_id: companyId,
      research: researchObj,
    };
  }

  private aiProspectHistoryTableReady = false;

  private async ensureAiProspectHistoryTable() {
    if (this.aiProspectHistoryTableReady) return;
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS crm_ai_prospect_history (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        erp_company_id INT NOT NULL,
        user_id INT NOT NULL,
        company_name VARCHAR(255) NOT NULL,
        normalized_name VARCHAR(255) NOT NULL,
        email_domain VARCHAR(255) NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'SHOWN',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_org_norm (erp_company_id, normalized_name),
        INDEX idx_org_updated (erp_company_id, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    this.aiProspectHistoryTableReady = true;
  }

  async dismissAiProspect(
    user: CrmAuthUser,
    body: { name: string; email_domain?: string | null },
  ) {
    await this.ensureAiProspectHistoryTable();
    const name = String(body?.name || '').trim();
    const norm = normalizeCompanyName(name);
    if (!norm) return { ok: true };
    const orgId = user.erp_company_id || 3;
    const dom = body?.email_domain
      ? String(body.email_domain).trim().toLowerCase().slice(0, 255)
      : null;

    await this.db.execute(
      `INSERT INTO crm_ai_prospect_history
        (erp_company_id, user_id, company_name, normalized_name, email_domain, status)
       VALUES (?, ?, ?, ?, ?, 'DISMISSED')
       ON DUPLICATE KEY UPDATE
        status = 'DISMISSED',
        user_id = VALUES(user_id),
        email_domain = COALESCE(VALUES(email_domain), email_domain),
        updated_at = CURRENT_TIMESTAMP`,
      [orgId, user.id, name.slice(0, 255), norm.slice(0, 255), dom],
    );
    return { ok: true };
  }

  async clearAiProspectHistory(user: CrmAuthUser) {
    await this.ensureAiProspectHistoryTable();
    const orgId = user.erp_company_id || 3;
    await this.db.execute(`DELETE FROM crm_ai_prospect_history WHERE erp_company_id = ?`, [orgId]);
    return { cleared: true };
  }

  async searchAiProspects(
    user: CrmAuthUser,
    body: {
      prompt?: string;
      country?: string;
      count?: number;
      excludeExisting?: boolean;
      skipSeen?: boolean;
      excludeNames?: string[];
      lookalikeCompanyIds?: number[];
      division?: number;
      qualifyingQuestions?: string[];
    },
  ) {
    await this.ensureAiProspectHistoryTable();
    const queryText = String(body?.prompt || '').trim();
    const lookalikeIds = Array.isArray(body?.lookalikeCompanyIds)
      ? Array.from(
          new Set(
            body.lookalikeCompanyIds
              .map((id) => Number(id))
              .filter((id) => Number.isFinite(id) && id > 0),
          ),
        ).slice(0, 3)
      : [];

    if (!queryText && lookalikeIds.length === 0) {
      throw new BadRequestException(
        'Please enter a prospecting prompt or select at least 1 reference customer.',
      );
    }

    if (queryText) {
      const intent = validateAiBusinessIntent(queryText, 'prospecting');
      if (!intent.allowed) {
        await logSecurityEvent(this.db, {
          eventType: 'AI_OFF_TOPIC_BLOCKED',
          severity: 'WARNING',
          actorUserId: user.id,
          actorEmail: user.email,
          targetType: 'AI_PROSPECTING',
          targetLabel: queryText.slice(0, 200),
          details: { reason: intent.reason },
        });
        throw new BadRequestException(intent.reason);
      }
      await logSecurityEvent(this.db, {
        eventType: 'AI_PROSPECT_SEARCH',
        severity: 'INFO',
        actorUserId: user.id,
        actorEmail: user.email,
        targetType: 'AI_PROSPECTING',
        targetLabel: queryText.slice(0, 200),
      });
    }
    const orgId =
      Number(body?.division) === 7 || Number(body?.division) === 3
        ? Number(body.division)
        : user.erp_company_id || 3;
    const countryFilter = String(body?.country || '').trim();
    const count = Math.max(1, Math.min(12, Math.floor(Number(body?.count) || 8)));
    const excludeExisting = body?.excludeExisting !== false;
    const skipSeen = body?.skipSeen !== false;

    const compVis = buildCompanyVisibilityWhere(user, 'c', orgId);

    let lookalikeRows: any[] = [];
    if (lookalikeIds.length > 0) {
      const ph = lookalikeIds.map(() => '?').join(', ');
      lookalikeRows = await this.db.query<any[]>(
        `SELECT c.id, c.name, c.country, c.city, c.customer_type, c.customer_category, c.brand_name, c.website, c.notes
         FROM crm_companies c
         WHERE c.id IN (${ph}) AND ${compVis.sql}`,
        [...lookalikeIds, ...compVis.params],
      );
      if (!lookalikeRows || lookalikeRows.length === 0) {
        throw new BadRequestException(
          'Selected reference customers were not found or you do not have access.',
        );
      }
    }

    const [existingRows, seenRows] = await Promise.all([
      this.db.query<any[]>(
        `SELECT c.id, c.name, c.normalized_name, c.email_domains, c.customer_type, c.country
         FROM crm_companies c
         WHERE ${compVis.sql}`,
        compVis.params,
      ),
      skipSeen
        ? this.db.query<any[]>(
            `SELECT company_name, normalized_name, email_domain
             FROM crm_ai_prospect_history
             WHERE erp_company_id = ?
             ORDER BY updated_at DESC
             LIMIT 120`,
            [orgId],
          )
        : Promise.resolve([]),
    ]);

    const byNormName = new Map<string, { id: number; customer_type: string }>();
    const byDomain = new Map<string, { id: number; customer_type: string }>();
    const existingExcludeNames: string[] = [];

    for (const r of existingRows || []) {
      const info = { id: Number(r.id), customer_type: String(r.customer_type || 'POTENTIAL') };
      if (r.normalized_name) byNormName.set(String(r.normalized_name), info);
      for (const dom of splitCsv(r.email_domains)) {
        byDomain.set(dom.toLowerCase(), info);
      }
      if (
        excludeExisting &&
        r.name &&
        (!countryFilter ||
          String(r.country || '').toLowerCase() === countryFilter.toLowerCase())
      ) {
        existingExcludeNames.push(String(r.name).trim());
      }
    }

    if (excludeExisting && existingExcludeNames.length < 25) {
      for (const r of existingRows || []) {
        if (r.name && !existingExcludeNames.includes(String(r.name).trim())) {
          existingExcludeNames.push(String(r.name).trim());
          if (existingExcludeNames.length >= 60) break;
        }
      }
    }

    const combinedExcludes: string[] = [];
    const seenExcludeNorms = new Set<string>();
    const strictExcludeNorms = new Set<string>();

    const pushExclude = (raw: string, strict: boolean) => {
      const clean = String(raw || '').trim();
      const norm = normalizeCompanyName(clean);
      if (!clean || !norm) return;
      if (strict) strictExcludeNorms.add(norm);
      if (seenExcludeNorms.has(norm)) return;
      seenExcludeNorms.add(norm);
      combinedExcludes.push(clean);
    };

    if (Array.isArray(body?.excludeNames)) {
      for (const n of body.excludeNames) pushExclude(n, true);
    }
    if (skipSeen) {
      for (const s of seenRows || []) pushExclude(s.company_name, true);
    }
    if (excludeExisting) {
      for (const n of existingExcludeNames) pushExclude(n, false);
    }
    for (const lr of lookalikeRows) {
      if (lr?.name) pushExclude(lr.name, true);
    }

    const lookalikeContext =
      lookalikeRows.length > 0
        ? [
            `REFERENCE LOOKALIKE CUSTOMERS (find companies with a similar business model, product tier, and buyer profile to these Earthfoam customers):`,
            ...lookalikeRows.map((lr) =>
              [
                `- ${lr.name}`,
                lr.country ? `(${[lr.city, lr.country].filter(Boolean).join(', ')})` : '',
                lr.customer_category ? `Category: ${lr.customer_category}` : '',
                lr.brand_name ? `Brand: ${lr.brand_name}` : '',
                lr.website ? `Web: ${lr.website}` : '',
                lr.notes ? `Notes: ${String(lr.notes).slice(0, 140)}` : '',
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ].join('\n')
        : '';

    const criteriaQuestions = sanitizeQualifyingQuestions(body?.qualifyingQuestions, orgId === 7);
    const criteriaContext =
      criteriaQuestions.length > 0
        ? `QUALIFYING CRITERIA TO PRIORITIZE (favor companies that satisfy these):\n${criteriaQuestions
            .map((q) => `- ${q}`)
            .join('\n')}`
        : '';

    const prompt = [
      orgId === 7
        ? `You are a B2B & hospitality lead generation assistant for Earthfoam Sri Lanka (manufacturer of natural & organic latex mattresses, toppers, pillows, and cushions for Sri Lankan hotels, villas, furniture stores, and retailers).`
        : `You are a B2B export lead generation assistant for Earthfoam (Sri Lankan manufacturer of GOLS-certified organic & natural latex foam cores, sheets, mattress toppers, and pillows).`,
      `Use Google Search to find ${count} real, currently active B2B companies matching this request:`,
      queryText ? `Query: "${queryText}"` : `Query: "Find lookalike prospects similar to our reference customers below."`,
      lookalikeContext,
      criteriaContext,
      countryFilter ? `Target Country/Region: "${countryFilter}"` : '',
      combinedExcludes.length > 0
        ? `IMPORTANT: DO NOT include any of these companies (already in CRM or previously shown/dismissed — find completely fresh alternatives instead): ${combinedExcludes.slice(0, 120).join(', ')}`
        : '',
      ``,
      `Rules:`,
      `- Only include real companies with an official brand/company website (NO blogs, review sites, Wikipedia, Amazon/Walmart marketplaces, or business directories).`,
      orgId === 7
        ? `- Prefer boutique hotels, resorts, villa groups, furniture stores, interior/bedding retailers, and hospitality procurement groups in Sri Lanka.`
        : `- Prefer mattress brands, bedding manufacturers, sleep product companies, foam distributors, and organic/eco home retailers.`,
      `- Return ONLY valid JSON (no markdown fences, no commentary) matching this exact schema:`,
      `{`,
      `  "search_summary": "1 short sentence summarizing what was found.",`,
      `  "prospects": [`,
      `    {`,
      `      "name": "Company Name",`,
      `      "website": "https://example.com",`,
      `      "email_domain": "example.com",`,
      `      "country": "Country Name",`,
      `      "city": "City or null",`,
      `      "business_type": "e.g. Organic Mattress Brand",`,
      `      "icp_score": 0 to 100 integer,`,
      `      "icp_tier": "HIGH" | "MEDIUM" | "LOW",`,
      `      "summary": "1-2 short sentences on what they make or sell.",`,
      `      "why_good_fit": "1 short sentence on why they fit Earthfoam.",`,
      `      "recommended_products": ["Latex Cores", "Toppers"],`,
      `      "public_email": "info@example.com or null if not publicly listed",`,
      `      "source_title": "Short title of the webpage where you verified this company",`,
      `      "source_url": "https://... exact URL where this company was found/verified",`,
      `      "suggested_outreach": "Short 3-4 sentence tailored cold intro email body (no subject line)."`,
      `    }`,
      `  ]`,
      `}`,
    ]
      .filter(Boolean)
      .join('\n');

    const quotaTarget =
      queryText || lookalikeRows.map((l) => l.name).join(', ') || 'lookalike';
    const quotaSlot = await reserveDailyTextAiQuota(this.db, user, 'AI_PROSPECTS', quotaTarget.slice(0, 120));
    let searchRes: { parsed: any; sources: any[]; model: string };
    try {
      searchRes = await this.callGeminiGrounded(prompt);
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }
    const { parsed, sources, model } = searchRes;
    const rawProspects: any[] = Array.isArray(parsed?.prospects) ? parsed.prospects : [];

    const prospects = rawProspects
      .map((p) => {
        const name = String(p?.name || '').trim();
        const norm = normalizeCompanyName(name);
        const rawDom = String(p?.email_domain || '')
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/^www\./, '')
          .split('/')[0];
        const existingInfo =
          (norm && byNormName.get(norm)) || (rawDom && byDomain.get(rawDom)) || null;

        const score = Math.max(0, Math.min(100, Math.round(Number(p?.icp_score) || 0)));
        const rawTier = String(p?.icp_tier || '').toUpperCase();
        const icpTier =
          rawTier === 'HIGH' || rawTier === 'MEDIUM' || rawTier === 'LOW'
            ? rawTier
            : score >= 75
              ? 'HIGH'
              : score >= 45
                ? 'MEDIUM'
                : 'LOW';

        const websiteStr = sanitizeHttpUrl(p?.website);
        const sourceUrl = sanitizeHttpUrl(p?.source_url) || websiteStr;
        const sourceTitle = p?.source_title
          ? String(p.source_title).trim()
          : rawDom || name || 'Official Website';

        return {
          name,
          norm,
          website: websiteStr,
          email_domain: rawDom || null,
          country: p?.country ? String(p.country).trim() : countryFilter || null,
          city: p?.city ? String(p.city).trim() : null,
          business_type: String(p?.business_type || 'B2B Prospect'),
          icp_score: score,
          icp_tier: icpTier,
          summary: String(p?.summary || ''),
          why_good_fit: String(p?.why_good_fit || ''),
          recommended_products: Array.isArray(p?.recommended_products)
            ? p.recommended_products.slice(0, 4)
            : [],
          public_email: p?.public_email ? String(p.public_email).trim() : null,
          source_title: sourceTitle,
          source_url: sourceUrl,
          suggested_outreach: String(p?.suggested_outreach || ''),
          already_in_crm: Boolean(existingInfo),
          existing_company_id: existingInfo?.id || null,
          existing_customer_type: existingInfo?.customer_type || null,
        };
      })
      .filter((p) => p.name && !strictExcludeNorms.has(p.norm))
      .map(({ norm: _norm, ...rest }) => rest);

    // Record surfaced prospects so future searches / "Find Fresh Batch" can skip them
    for (const p of prospects) {
      const norm = normalizeCompanyName(p.name);
      if (!norm) continue;
      await this.db
        .execute(
          `INSERT INTO crm_ai_prospect_history
            (erp_company_id, user_id, company_name, normalized_name, email_domain, status)
           VALUES (?, ?, ?, ?, ?, 'SHOWN')
           ON DUPLICATE KEY UPDATE
            email_domain = COALESCE(VALUES(email_domain), email_domain),
            updated_at = CURRENT_TIMESTAMP`,
          [
            orgId,
            user.id,
            p.name.slice(0, 255),
            norm.slice(0, 255),
            p.email_domain ? p.email_domain.slice(0, 255) : null,
          ],
        )
        .catch(() => {});
    }

    const histCountRows = await this.db
      .query<any[]>(
        `SELECT COUNT(*) AS cnt FROM crm_ai_prospect_history WHERE erp_company_id = ?`,
        [orgId],
      )
      .catch(() => []);

    return {
      search_summary: String(parsed?.search_summary || `Found ${prospects.length} prospects.`),
      count: prospects.length,
      seen_history_count: Number(histCountRows?.[0]?.cnt || 0),
      lookalike_names: lookalikeRows.map((l) => String(l.name)),
      model,
      sources,
      prospects,
    };
  }

  async deepDiveAiProspect(
    user: CrmAuthUser,
    body: {
      name: string;
      website?: string;
      country?: string;
      summary?: string;
      qualifyingQuestions?: string[];
      division?: number;
    },
  ) {
    const name = String(body?.name || '').trim();
    if (!name) {
      throw new BadRequestException('Company name is required for deep dive.');
    }

    const isRetail = Number(body?.division || user.erp_company_id) === 7;
    const questions = sanitizeQualifyingQuestions(body?.qualifyingQuestions, isRetail);
    const qualifyingSchemaBlock =
      questions.length > 0
        ? [
            `  "qualifying_answers": [`,
            ...questions.map(
              (q, i) =>
                `    { "question": ${JSON.stringify(q)}, "status": "YES" | "NO" | "UNKNOWN", "answer": "Short verified answer or Not found", "evidence_url": "https://... or null" }${i < questions.length - 1 ? ',' : ''}`,
            ),
            `  ],`,
          ].join('\n')
        : `  "qualifying_answers": [],`;

    const prompt = [
      `You are a B2B marketing & sales intelligence researcher for Earthfoam (Sri Lankan manufacturer of GOLS-certified organic & natural latex foam cores, sheets, mattress toppers, and pillows).`,
      `Use Google Search to do a detailed background brief on this prospect so our marketing and sales team can craft a targeted approach:`,
      `- Company: "${name}"`,
      body?.website ? `- Website: ${body.website}` : '',
      body?.country ? `- Country: ${body.country}` : '',
      body?.summary ? `- Context: ${body.summary}` : '',
      ``,
      `Rules:`,
      `- Never guess or fabricate facts. For qualifying_answers, if you cannot verify a fact on a real webpage, set status to "UNKNOWN", answer to "Not found", and evidence_url to null.`,
      `- Return ONLY valid JSON (no markdown fences, no commentary) matching this exact schema:`,
      `{`,
      `  "company_overview": "2-3 concise sentences about who they are, their positioning, and market presence.",`,
      `  "vision_mission": "1-2 sentences summarizing their stated vision, mission, sustainability commitment, or brand ethos (or 'Not publicly stated' if unavailable).",`,
      `  "recent_news": [`,
      `    { "headline": "Short headline", "date": "Year or Month Year", "summary": "1 concise sentence." }`,
      `  ],`,
      qualifyingSchemaBlock,
      `  "marketing_hooks": ["3 to 4 actionable talking points / marketing angles our team can use when reaching out."],`,
      `  "target_audience": "1 concise sentence describing who buys from them.",`,
      `  "products_and_certifications": ["Products and certifications like GOLS, GOTS, OEKO-TEX, CertiPUR-US if mentioned."],`,
      `  "decision_maker_roles": ["2 to 4 relevant B2B roles to target, e.g. Head of Procurement, Product Development Manager, Brand Director"],`,
      `  "earthfoam_pitch_strategy": "2 concise sentences on how Earthfoam should position itself to win this account.",`,
      `  "suggested_subject": "Concise 5-8 word B2B email subject line tailored to them.",`,
      `  "cold_outreach_draft": "4-5 sentence tailored B2B outreach email body (no subject line) referencing their mission/products.",`,
      `  "whatsapp_outreach_draft": "2-3 sentence friendly WhatsApp intro message referencing their products."`,
      `}`,
    ]
      .filter(Boolean)
      .join('\n');

    const quotaSlot = await reserveDailyTextAiQuota(this.db, user, 'AI_PROSPECT_DEEP_DIVE', name.slice(0, 120));
    let diveRes: { parsed: any; sources: any[]; model: string };
    try {
      diveRes = await this.callGeminiGrounded(prompt);
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }
    const { parsed, sources, model } = diveRes;

    const qualifyingAnswers = Array.isArray(parsed?.qualifying_answers)
      ? parsed.qualifying_answers.slice(0, 6).map((q: any) => {
          const st = String(q?.status || 'UNKNOWN').toUpperCase();
          return {
            question: String(q?.question || '').slice(0, 200),
            status: st === 'YES' || st === 'NO' ? st : 'UNKNOWN',
            answer: String(q?.answer || 'Not found').slice(0, 300),
            evidence_url: sanitizeHttpUrl(q?.evidence_url),
          };
        })
      : [];

    return {
      name,
      model,
      sources,
      deep_dive: {
        company_overview: String(parsed?.company_overview || ''),
        vision_mission: String(parsed?.vision_mission || 'Not publicly stated'),
        recent_news: Array.isArray(parsed?.recent_news) ? parsed.recent_news.slice(0, 4) : [],
        qualifying_answers: qualifyingAnswers,
        marketing_hooks: Array.isArray(parsed?.marketing_hooks)
          ? parsed.marketing_hooks.slice(0, 5)
          : [],
        target_audience: String(parsed?.target_audience || ''),
        products_and_certifications: Array.isArray(parsed?.products_and_certifications)
          ? parsed.products_and_certifications.slice(0, 8)
          : [],
        decision_maker_roles: Array.isArray(parsed?.decision_maker_roles)
          ? parsed.decision_maker_roles.slice(0, 5)
          : [],
        earthfoam_pitch_strategy: String(parsed?.earthfoam_pitch_strategy || ''),
        suggested_subject: String(parsed?.suggested_subject || ''),
        cold_outreach_draft: String(parsed?.cold_outreach_draft || ''),
        whatsapp_outreach_draft: String(parsed?.whatsapp_outreach_draft || ''),
      },
    };
  }

  async findKeyContactsWithAi(
    user: CrmAuthUser,
    body: {
      companyId?: number;
      name?: string;
      website?: string;
      country?: string;
    },
  ) {
    let name = String(body?.name || '').trim();
    let website = body?.website ? String(body.website).trim() : '';
    let country = body?.country ? String(body.country).trim() : '';

    if (body?.companyId) {
      const companyId = Number(body.companyId);
      const vis = buildCompanyVisibilityWhere(user, 'c', null);
      const rows = await this.db.query<any[]>(
        `SELECT c.id, c.name, c.website, c.country
         FROM crm_companies c
         WHERE c.id = ? AND ${vis.sql}
         LIMIT 1`,
        [companyId, ...vis.params],
      );
      const comp = rows?.[0];
      if (!comp) {
        throw new NotFoundException('Company not found or access denied.');
      }
      if (!name) name = String(comp.name || '').trim();
      if (!website && comp.website) website = String(comp.website).trim();
      if (!country && comp.country) country = String(comp.country).trim();
    }

    if (!name) {
      throw new BadRequestException('Company name is required to search for key contacts.');
    }

    const prompt = [
      `You are a B2B sales research assistant for Earthfoam.`,
      `Use Google Search to find publicly listed key decision-makers and official procurement/sales contacts at this company:`,
      `- Company: "${name}"`,
      website ? `- Website: ${website}` : '',
      country ? `- Country: ${country}` : '',
      ``,
      `Target roles: Founder, CEO, Managing Director, Head of Purchasing/Sourcing, Procurement Manager, Product Development Director, Supply Chain Manager, or Hotel General/Purchasing Manager.`,
      ``,
      `STRICT RULES:`,
      `- ONLY return people and contact details that are publicly verifiable on the company's website, press releases, or public LinkedIn profiles.`,
      `- NEVER guess, infer, or fabricate personal email addresses (like first.last@domain.com). Set "email" to null unless that exact email address appears publicly on a cited page (or is an official public procurement/sales inbox like purchasing@ or sales@).`,
      `- Return 2 to 5 contacts max. Return ONLY valid JSON (no markdown fences) matching this schema:`,
      `{`,
      `  "contacts": [`,
      `    {`,
      `      "full_name": "Person Name (or 'Procurement Team' if only a generic public inbox is found)",`,
      `      "title": "Job Title",`,
      `      "role_tag": "PRIMARY" | "PURCHASING" | "MARKETING" | "FINANCE" | "LOGISTICS" | "OTHER",`,
      `      "email": "verified public email or null",`,
      `      "phone": "verified public phone or null",`,
      `      "linkedin": "https://linkedin.com/in/... or null",`,
      `      "source_url": "https://... page where this person/contact was found",`,
      `      "confidence": "HIGH" | "MEDIUM" | "LOW"`,
      `    }`,
      `  ]`,
      `}`,
    ]
      .filter(Boolean)
      .join('\n');

    const quotaSlot = await reserveDailyTextAiQuota(
      this.db,
      user,
      'FIND_KEY_CONTACTS',
      name.slice(0, 120),
    );
    let res: { parsed: any; sources: any[]; model: string };
    try {
      res = await this.callGeminiGrounded(prompt);
    } catch (err) {
      await quotaSlot.release();
      throw err;
    }

    const allowedRoles = new Set(['PRIMARY', 'PURCHASING', 'MARKETING', 'FINANCE', 'LOGISTICS', 'OTHER']);
    const contacts = (Array.isArray(res.parsed?.contacts) ? res.parsed.contacts : [])
      .slice(0, 6)
      .map((c: any) => {
        const rawEmail = String(c?.email || '').trim().toLowerCase();
        const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;
        const rawRole = String(c?.role_tag || 'OTHER').trim().toUpperCase();
        const rawConf = String(c?.confidence || 'MEDIUM').trim().toUpperCase();
        return {
          full_name: String(c?.full_name || '').trim().slice(0, 180),
          title: c?.title ? String(c.title).trim().slice(0, 150) : null,
          role_tag: allowedRoles.has(rawRole) ? rawRole : 'OTHER',
          email,
          phone: c?.phone ? String(c.phone).trim().slice(0, 60) : null,
          linkedin: sanitizeHttpUrl(c?.linkedin),
          source_url: sanitizeHttpUrl(c?.source_url),
          confidence: rawConf === 'HIGH' || rawConf === 'LOW' ? rawConf : 'MEDIUM',
        };
      })
      .filter((c: any) => c.full_name);

    return {
      name,
      model: res.model,
      sources: res.sources,
      contacts,
    };
  }

  async exportAiProspectsExcel(body: { prospects: any[]; searchPrompt?: string }): Promise<Buffer> {
    const prospects = Array.isArray(body?.prospects) ? body.prospects : [];
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('AI Prospects');

    ws.columns = [
      { header: 'Company Name', key: 'name', width: 28 },
      { header: 'CRM Status', key: 'crm_status', width: 22 },
      { header: 'ICP Score', key: 'icp_score', width: 12 },
      { header: 'ICP Fit', key: 'icp_tier', width: 12 },
      { header: 'Business Type', key: 'business_type', width: 24 },
      { header: 'Country', key: 'country', width: 16 },
      { header: 'City', key: 'city', width: 16 },
      { header: 'Website', key: 'website', width: 30 },
      { header: 'Email Domain', key: 'email_domain', width: 22 },
      { header: 'Public Email', key: 'public_email', width: 28 },
      { header: 'Recommended Pitch', key: 'recommended_products', width: 30 },
      { header: 'Summary', key: 'summary', width: 42 },
      { header: 'Why They Fit', key: 'why_good_fit', width: 38 },
      { header: 'Source URL', key: 'source_url', width: 34 },
      { header: 'Suggested Cold Intro', key: 'suggested_outreach', width: 48 },
    ];

    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: 15 },
    };

    for (const p of prospects) {
      let crmStatus = 'New Prospect';
      if (p?.already_in_crm) {
        if (p.existing_customer_type === 'CURRENT') crmStatus = 'Existing Current Customer';
        else if (p.existing_customer_type === 'SAMPLE') crmStatus = 'Existing Sample Customer';
        else crmStatus = 'Already Prospect in CRM';
      }
      ws.addRow({
        name: p?.name || '',
        crm_status: crmStatus,
        icp_score: p?.icp_score ?? '',
        icp_tier: p?.icp_tier || '',
        business_type: p?.business_type || '',
        country: p?.country || '',
        city: p?.city || '',
        website: p?.website || '',
        email_domain: p?.email_domain || '',
        public_email: p?.public_email || '',
        recommended_products: Array.isArray(p?.recommended_products)
          ? p.recommended_products.join(', ')
          : '',
        summary: p?.summary || '',
        why_good_fit: p?.why_good_fit || '',
        source_url: p?.source_url || p?.website || '',
        suggested_outreach: p?.suggested_outreach || '',
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }
}
