import { BadRequestException, Injectable } from '@nestjs/common';
import Holidays from 'date-holidays';
import { DbService } from '../db/db.service';
import { CrmAuthUser, buildCompanyVisibilityWhere } from '../common/visibility.util';

export type EventCategory =
  | 'GREETING'
  | 'INTERNATIONAL'
  | 'OFFICE_CLOSED'
  | 'TRADE_SHOW'
  | 'HIDDEN';

export interface CrmEventItem {
  id: number | null;
  event_key: string;
  title: string;
  country: string;
  event_date: string;
  days_until: number;
  category: EventCategory;
  default_category: EventCategory;
  account_count: number;
  suggested_subject: string;
  notes: string | null;
  is_custom: boolean;
  is_overridden: boolean;
}

const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'US',
  'united states': 'US',
  'united states of america': 'US',
  uk: 'GB',
  'united kingdom': 'GB',
  'great britain': 'GB',
  england: 'GB',
  uae: 'AE',
  'united arab emirates': 'AE',
  'south korea': 'KR',
  'korea, republic of': 'KR',
  'sri lanka': 'LK',
  russia: 'RU',
  'russian federation': 'RU',
  vietnam: 'VN',
  'viet nam': 'VN',
  taiwan: 'TW',
  'hong kong': 'HK',
  czechia: 'CZ',
  'czech republic': 'CZ',
  turkey: 'TR',
  turkiye: 'TR',
  netherlands: 'NL',
  'the netherlands': 'NL',
};

const GREETING_PATTERNS = [
  /new year/i,
  /chinese new year/i,
  /lunar new year/i,
  /spring festival/i,
  /christmas/i,
  /independence/i,
  /national day/i,
  /canada day/i,
  /australia day/i,
  /republic day/i,
  /diwali|deepavali/i,
  /eid/i,
  /ramadan|ramazan/i,
  /thanksgiving/i,
  /easter/i,
  /vesak/i,
  /sinhala.*tamil/i,
  /songkran/i,
  /chuseok/i,
  /mid-autumn|moon festival/i,
  /golden week/i,
  /bastille/i,
  /unity day/i,
  /king'?s birthday|queen'?s birthday/i,
  /foundation day/i,
  /liberation day/i,
  /anzac/i,
  /dragon boat/i,
  /ching ming|qingming/i,
  /box(ing)? day/i,
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function thirdFridayOfMarch(year: number): string {
  const march1 = new Date(year, 2, 1);
  const offset = (5 - march1.getDay() + 7) % 7;
  const firstFriday = 1 + offset;
  const thirdFriday = firstFriday + 14;
  return `${year}-03-${pad2(thirdFriday)}`;
}

function getInternationalDays(year: number) {
  return [
    {
      slug: 'new-years-day',
      title: "New Year's Day",
      date: `${year}-01-01`,
      subject: `Happy New Year ${year} from Earthfoam!`,
    },
    {
      slug: 'womens-day',
      title: "International Women's Day",
      date: `${year}-03-08`,
      subject: "Celebrating International Women's Day — Warm Wishes from Earthfoam",
    },
    {
      slug: 'world-sleep-day',
      title: 'World Sleep Day',
      date: thirdFridayOfMarch(year),
      subject: 'Happy World Sleep Day from Earthfoam!',
    },
    {
      slug: 'world-health-day',
      title: 'World Health Day',
      date: `${year}-04-07`,
      subject: 'Warm Wishes on World Health Day — Earthfoam',
    },
    {
      slug: 'earth-day',
      title: 'Earth Day',
      date: `${year}-04-22`,
      subject: 'Happy Earth Day from Earthfoam — Naturally Sustainable',
    },
    {
      slug: 'workers-day',
      title: "International Workers' Day",
      date: `${year}-05-01`,
      subject: "Warm Wishes on International Workers' Day — Earthfoam",
    },
    {
      slug: 'world-environment-day',
      title: 'World Environment Day',
      date: `${year}-06-05`,
      subject: 'Happy World Environment Day from Earthfoam!',
    },
    {
      slug: 'world-spine-day',
      title: 'World Spine Day',
      date: `${year}-10-16`,
      subject: 'Supporting Healthy Sleep & Posture on World Spine Day — Earthfoam',
    },
    {
      slug: 'sustainability-day',
      title: 'World Sustainability Day',
      date: `${year}-11-15`,
      subject: 'Building a Greener Future Together — Earthfoam',
    },
    {
      slug: 'seasons-greetings',
      title: "Season's Greetings & Year-End Wishes",
      date: `${year}-12-20`,
      subject: "Season's Greetings & Best Wishes from Earthfoam!",
    },
  ];
}

@Injectable()
export class EventsService {
  private readonly hd = new Holidays();
  private readonly countryNameToIso = new Map<string, string>();

  constructor(private readonly db: DbService) {
    const map = this.hd.getCountries('en') || {};
    for (const [iso, name] of Object.entries(map)) {
      if (name) {
        this.countryNameToIso.set(String(name).trim().toLowerCase(), iso);
      }
    }
    for (const [alias, iso] of Object.entries(COUNTRY_ALIASES)) {
      this.countryNameToIso.set(alias, iso);
    }
  }

  private resolveIsoCode(countryName: string): string | null {
    const clean = String(countryName || '').trim().toLowerCase();
    if (!clean || clean === 'global') return null;
    if (this.countryNameToIso.has(clean)) {
      return this.countryNameToIso.get(clean)!;
    }
    for (const [name, iso] of this.countryNameToIso.entries()) {
      if (clean.includes(name) || name.includes(clean)) {
        return iso;
      }
    }
    return null;
  }

  private classifyHoliday(name: string, type: string): EventCategory | null {
    if (type !== 'public' && type !== 'bank') {
      return null;
    }
    for (const re of GREETING_PATTERNS) {
      if (re.test(name)) return 'GREETING';
    }
    return 'OFFICE_CLOSED';
  }

  private buildCountryEvents(
    country: string,
    accountCount: number,
    years: number[],
  ): Array<Omit<CrmEventItem, 'id' | 'days_until' | 'is_custom' | 'is_overridden'>> {
    const iso = this.resolveIsoCode(country);
    if (!iso) return [];
    const out: Array<Omit<CrmEventItem, 'id' | 'days_until' | 'is_custom' | 'is_overridden'>> = [];

    try {
      const countryHd = new Holidays(iso);
      for (const yr of years) {
        const list = countryHd.getHolidays(yr) || [];
        for (const h of list) {
          const cat = this.classifyHoliday(String(h.name || ''), String(h.type || ''));
          if (!cat) continue;
          const dateStr = String(h.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
          const slug = String(h.name || '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 60);
          out.push({
            event_key: `hl:${iso}:${dateStr}:${slug}`,
            title: String(h.name).trim(),
            country,
            event_date: dateStr,
            category: cat,
            default_category: cat,
            account_count: accountCount,
            suggested_subject: `Warm Wishes on ${String(h.name).trim()} — Earthfoam`,
            notes: null,
          });
        }
      }
    } catch {
      // ignore unsupported country code
    }
    return out;
  }

  async listEvents(user: CrmAuthUser, query: Record<string, string>) {
    const requestedDiv = query.division ? Number(query.division) : null;
    const days = Math.min(366, Math.max(7, Number(query.days || 90)));
    const includeOfficeClosed = query.includeOfficeClosed === 'true';
    const includeHidden = query.includeHidden === 'true';
    const filterCountry = String(query.country || '').trim();
    const filterCategory = String(query.category || '').trim();

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(today.getTime() + days * 86_400_000);
    const startStr = toIsoDate(today);
    const endStr = toIsoDate(end);

    const years = Array.from(new Set([today.getFullYear(), end.getFullYear()]));

    const vis = buildCompanyVisibilityWhere(user, 'c', requestedDiv);
    const countryRows = await this.db.query<any[]>(
      `SELECT c.country, COUNT(*) AS cnt
       FROM crm_companies c
       WHERE ${vis.sql} AND c.country IS NOT NULL AND TRIM(c.country) <> ''
       GROUP BY c.country
       ORDER BY cnt DESC`,
      vis.params,
    );

    const countryCountMap = new Map<string, number>();
    let totalVisibleAccounts = 0;
    for (const r of countryRows) {
      const cname = String(r.country).trim();
      const cnt = Number(r.cnt || 0);
      countryCountMap.set(cname, cnt);
      totalVisibleAccounts += cnt;
    }

    const dbEvents = await this.db.query<any[]>(
      `SELECT * FROM crm_events WHERE event_date BETWEEN ? AND ? ORDER BY event_date ASC`,
      [startStr, endStr],
    );
    const overrideByKey = new Map<string, any>();
    const customRows: any[] = [];
    for (const row of dbEvents) {
      if (row.is_custom) {
        customRows.push(row);
      } else if (row.event_key) {
        overrideByKey.set(String(row.event_key), row);
      }
    }

    const candidates: CrmEventItem[] = [];

    const pushCandidate = (
      base: Omit<CrmEventItem, 'id' | 'days_until' | 'is_custom' | 'is_overridden'>,
    ) => {
      if (base.event_date < startStr || base.event_date > endStr) return;
      const ov = overrideByKey.get(base.event_key);
      const effectiveCategory: EventCategory = ov ? ov.category : base.category;
      const eventDateObj = new Date(`${base.event_date}T00:00:00`);
      const daysUntil = Math.round((eventDateObj.getTime() - today.getTime()) / 86_400_000);
      candidates.push({
        id: ov ? Number(ov.id) : null,
        event_key: base.event_key,
        title: ov?.title || base.title,
        country: base.country,
        event_date: base.event_date,
        days_until: daysUntil,
        category: effectiveCategory,
        default_category: base.default_category,
        account_count: base.account_count,
        suggested_subject: ov?.suggested_subject || base.suggested_subject,
        notes: ov?.notes || base.notes,
        is_custom: false,
        is_overridden: Boolean(ov),
      });
    };

    // 1. Country holidays for countries where the user has visible accounts
    for (const [country, cnt] of countryCountMap.entries()) {
      const items = this.buildCountryEvents(country, cnt, years);
      for (const item of items) {
        pushCandidate(item);
      }
    }

    // 2. Global International Days
    for (const yr of years) {
      for (const g of getInternationalDays(yr)) {
        pushCandidate({
          event_key: `intl:${yr}:${g.slug}`,
          title: g.title,
          country: 'GLOBAL',
          event_date: g.date,
          category: 'INTERNATIONAL',
          default_category: 'INTERNATIONAL',
          account_count: totalVisibleAccounts,
          suggested_subject: g.subject,
          notes: 'Global observance — relevant across all customer regions',
        });
      }
    }

    // 3. Custom Events (Trade Shows, Regional Campaigns, etc.)
    for (const row of customRows) {
      const dateStr =
        row.event_date instanceof Date
          ? toIsoDate(row.event_date)
          : String(row.event_date).slice(0, 10);
      const eventDateObj = new Date(`${dateStr}T00:00:00`);
      const daysUntil = Math.round((eventDateObj.getTime() - today.getTime()) / 86_400_000);
      const cname = String(row.country || 'GLOBAL').trim();
      const cnt = cname === 'GLOBAL' ? totalVisibleAccounts : countryCountMap.get(cname) || 0;
      candidates.push({
        id: Number(row.id),
        event_key: row.event_key || `custom:${row.id}`,
        title: row.title,
        country: cname,
        event_date: dateStr,
        days_until: daysUntil,
        category: row.category,
        default_category: row.category,
        account_count: cnt,
        suggested_subject: row.suggested_subject || `Greetings from Earthfoam — ${row.title}`,
        notes: row.notes || null,
        is_custom: true,
        is_overridden: false,
      });
    }

    const filtered = candidates.filter((ev) => {
      if (ev.category === 'HIDDEN' && !includeHidden) return false;
      if (ev.category === 'OFFICE_CLOSED' && !includeOfficeClosed && filterCategory !== 'OFFICE_CLOSED') {
        return false;
      }
      if (filterCountry && ev.country !== filterCountry) return false;
      if (filterCategory && filterCategory !== 'ALL' && ev.category !== filterCategory) {
        return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (a.event_date !== b.event_date) return a.event_date.localeCompare(b.event_date);
      return b.account_count - a.account_count;
    });

    return {
      events: filtered,
      countries: Array.from(countryCountMap.entries()).map(([country, count]) => ({
        country,
        count,
      })),
    };
  }

  async getCompanyUpcoming(country: string) {
    const clean = String(country || '').trim();
    if (!clean) return [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(today.getTime() + 14 * 86_400_000);
    const startStr = toIsoDate(today);
    const endStr = toIsoDate(end);
    const years = Array.from(new Set([today.getFullYear(), end.getFullYear()]));

    const dbEvents = await this.db.query<any[]>(
      `SELECT * FROM crm_events WHERE event_date BETWEEN ? AND ? AND (country = ? OR country = 'GLOBAL')`,
      [startStr, endStr, clean],
    );
    const overrideByKey = new Map<string, any>();
    for (const r of dbEvents) {
      if (!r.is_custom && r.event_key) overrideByKey.set(String(r.event_key), r);
    }

    const results: any[] = [];
    for (const item of this.buildCountryEvents(clean, 1, years)) {
      if (item.event_date < startStr || item.event_date > endStr) continue;
      const ov = overrideByKey.get(item.event_key);
      const category = ov ? ov.category : item.category;
      if (category === 'HIDDEN' || category === 'OFFICE_CLOSED') continue;
      const d = new Date(`${item.event_date}T00:00:00`);
      results.push({
        title: ov?.title || item.title,
        country: item.country,
        event_date: item.event_date,
        days_until: Math.round((d.getTime() - today.getTime()) / 86_400_000),
        category,
        suggested_subject: ov?.suggested_subject || item.suggested_subject,
      });
    }

    for (const r of dbEvents) {
      if (!r.is_custom || r.category === 'HIDDEN' || r.category === 'OFFICE_CLOSED') continue;
      const dateStr =
        r.event_date instanceof Date ? toIsoDate(r.event_date) : String(r.event_date).slice(0, 10);
      const d = new Date(`${dateStr}T00:00:00`);
      results.push({
        title: r.title,
        country: r.country,
        event_date: dateStr,
        days_until: Math.round((d.getTime() - today.getTime()) / 86_400_000),
        category: r.category,
        suggested_subject: r.suggested_subject || `Greetings from Earthfoam — ${r.title}`,
      });
    }

    return results.sort((a, b) => a.event_date.localeCompare(b.event_date)).slice(0, 3);
  }

  async saveOverride(user: CrmAuthUser, body: any) {
    const eventKey = String(body?.event_key || '').trim();
    const title = String(body?.title || '').trim();
    const country = String(body?.country || 'GLOBAL').trim();
    const eventDate = String(body?.event_date || '').slice(0, 10);
    const category = body?.category as EventCategory;

    if (!eventKey || !title || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
      throw new BadRequestException('event_key, title, and valid event_date are required.');
    }

    await this.db.execute(
      `INSERT INTO crm_events
        (event_key, title, country, event_date, category, suggested_subject, notes, is_custom, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
       ON DUPLICATE KEY UPDATE
         category = VALUES(category),
         title = VALUES(title),
         suggested_subject = COALESCE(VALUES(suggested_subject), suggested_subject),
         notes = COALESCE(VALUES(notes), notes)`,
      [
        eventKey,
        title.slice(0, 200),
        country.slice(0, 80),
        eventDate,
        category || 'GREETING',
        body?.suggested_subject ? String(body.suggested_subject).slice(0, 255) : null,
        body?.notes ? String(body.notes) : null,
        user.id,
      ],
    );

    return { ok: true };
  }

  async createCustom(user: CrmAuthUser, body: any) {
    const title = String(body?.title || '').trim();
    const country = String(body?.country || 'GLOBAL').trim();
    const eventDate = String(body?.event_date || '').slice(0, 10);
    const category: EventCategory = body?.category || 'TRADE_SHOW';

    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
      throw new BadRequestException('Event title and valid date are required.');
    }

    const res: any = await this.db.execute(
      `INSERT INTO crm_events
        (title, country, event_date, category, suggested_subject, notes, is_custom, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        title.slice(0, 200),
        country.slice(0, 80),
        eventDate,
        category,
        body?.suggested_subject ? String(body.suggested_subject).slice(0, 255) : null,
        body?.notes ? String(body.notes) : null,
        user.id,
      ],
    );
    return { id: Number(res.insertId), ok: true };
  }

  async deleteEvent(id: number) {
    await this.db.execute(`DELETE FROM crm_events WHERE id = ?`, [id]);
    return { ok: true };
  }
}
