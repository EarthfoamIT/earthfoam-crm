import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import fs from 'fs';
import path from 'path';
import Holidays from 'date-holidays';
import { DbService } from '../db/db.service';
import { CrmAuthUser, buildCompanyVisibilityWhere } from '../common/visibility.util';
import { reserveDailyTextAiQuota } from '../common/ai-quota.util';
import { logSecurityEvent, validateAiBusinessIntent } from '../common/security.util';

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
  countries: string[];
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

function canonicalEventKey(title: string): string {
  const clean = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .trim();

  if (/\b(chinese|lunar)\s+new\s+year\b|\bspring\s+festival\b|\bseollal\b|\btet\b/.test(clean)) {
    return 'lunar-new-year';
  }
  if (/^(new\s+years?(\s+day)?|ano\s+novo|neujahr|jour\s+de\s+lan|nieuwjaar|nyarsdag|capodanno)$/.test(clean)) {
    return 'new-years-day';
  }
  if (/\bchristmas(\s+day)?\b|\bweihnachten\b|\bnoel\b|\bnavidad\b|\bnatal\b/.test(clean) && !/eve|box|2nd|second/.test(clean)) {
    return 'christmas';
  }
  if (/\bboxing\s+day\b|\bsecond\s+day\s+of\s+christmas\b|\bst\.?\s*stephen/.test(clean)) {
    return 'boxing-day';
  }
  if (/\bgood\s+friday\b|\bkarfreitag\b|\bvendredi\s+saint\b/.test(clean)) {
    return 'good-friday';
  }
  if (/\beaster\s+(sunday|day)\b|\bostersonntag\b|\bpasqua\b/.test(clean)) {
    return 'easter-sunday';
  }
  if (/\beaster\s+monday\b|\bostermontag\b|\blundi\s+de\s+paques\b/.test(clean)) {
    return 'easter-monday';
  }
  if (/\b(international\s+)?(workers|labour|labor)\s+day\b|\bmay\s+day\b|\btag\s+der\s+arbeit\b|\bfete\s+du\s+travail\b/.test(clean)) {
    return 'workers-day';
  }
  if (/\b(eid|id)[\s-]*(al|ul)?[\s-]*(fitr)\b|\bhari\s+raya\s+(puasa|aidilfitri)\b|\blebaran\b|\bramazan\s+bayrami\b/.test(clean)) {
    return 'eid-al-fitr';
  }
  if (/\b(eid|id)[\s-]*(al|ul)?[\s-]*(adha|alha)\b|\bhari\s+raya\s+haji\b|\bkurban\s+bayrami\b/.test(clean)) {
    return 'eid-al-adha';
  }
  if (/\bdiwali\b|\bdeepavali\b/.test(clean)) {
    return 'diwali';
  }
  if (/\bmid[\s-]*autumn\b|\bmoon\s+festival\b|\bchuseok\b/.test(clean)) {
    return 'mid-autumn';
  }
  if (/\bvesak\b|\bwesak\b/.test(clean)) {
    return 'vesak';
  }
  if (/\ball\s+saints\b|\ballerheiligen\b|\btoussaint\b/.test(clean)) {
    return 'all-saints-day';
  }
  if (/\bascension\b|\bchristi\s+himmelfahrt\b/.test(clean)) {
    return 'ascension-day';
  }
  if (/\bwhit\s+monday\b|\bpentecost\s+monday\b|\bpfingstmontag\b/.test(clean)) {
    return 'whit-monday';
  }
  if (/\bassumption\b|\bmaria\s+himmelfahrt\b/.test(clean)) {
    return 'assumption-day';
  }

  return (
    clean
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'event'
  );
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
  /\b(eid|id)[\s-]*(al|ul)?[\s-]*(fitr|adha|alha)\b/i,
  /ramadan|ramazan/i,
  /milad|mawlid/i,
  /thai\s+pongal/i,
  /mahasivarathri|maha\s+shivaratri/i,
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
  /good\s+friday/i,
  /memorial\s+day/i,
  /victoria\s+day/i,
  /family\s+day/i,
  /labou?r\s+day/i,
  /valentine/i,
  /mother'?s?\s+day/i,
  /father'?s?\s+day/i,
  /halloween/i,
];

const OBSERVANCE_GREETING_PATTERNS = [
  /easter/i,
  /valentine/i,
  /mother'?s?\s+day/i,
  /father'?s?\s+day/i,
  /halloween/i,
  /chinese new year|lunar new year/i,
  /diwali|deepavali/i,
  /\b(eid|id)[\s-]*(al|ul)?[\s-]*(fitr|adha|alha)\b/i,
  /ramadan|ramazan/i,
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
  private greetingCardTablesReady = false;
  private greetingCardLock: Promise<void> = Promise.resolve();

  private async withGreetingCardLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.greetingCardLock;
    let releaseLock!: () => void;
    this.greetingCardLock = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      releaseLock();
    }
  }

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
    if (/^\s*day\s+(before|after|following)\b/i.test(name)) {
      return type === 'public' || type === 'bank' ? 'OFFICE_CLOSED' : null;
    }
    if (type === 'observance') {
      for (const re of OBSERVANCE_GREETING_PATTERNS) {
        if (re.test(name)) return 'GREETING';
      }
      return null;
    }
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
  ): Array<{
    canonicalKey: string;
    singleRuleKey: string;
    title: string;
    country: string;
    event_date: string;
    category: EventCategory;
    default_category: EventCategory;
    account_count: number;
    suggested_subject: string;
    notes: string | null;
  }> {
    const iso = this.resolveIsoCode(country);
    if (!iso) return [];
    const countrySlug = country
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const out: Array<{
      canonicalKey: string;
      singleRuleKey: string;
      title: string;
      country: string;
      event_date: string;
      category: EventCategory;
      default_category: EventCategory;
      account_count: number;
      suggested_subject: string;
      notes: string | null;
    }> = [];

    try {
      const countryHd = new Holidays(iso, { languages: 'en' } as any);
      for (const yr of years) {
        const list = countryHd.getHolidays(yr) || [];
        for (const h of list) {
          const cat = this.classifyHoliday(String(h.name || ''), String(h.type || ''));
          if (!cat) continue;
          const dateStr = String(h.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
          const title = String(h.name).trim();
          const canonicalKey = canonicalEventKey(title);
          out.push({
            canonicalKey,
            singleRuleKey: `rule:hl:${countrySlug}:${canonicalKey}`,
            title,
            country,
            event_date: dateStr,
            category: cat,
            default_category: cat,
            account_count: accountCount,
            suggested_subject: `Warm Wishes on ${title} — Earthfoam`,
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

    // Load year-independent overrides + in-range custom events
    const [overrideRows, customRows] = await Promise.all([
      this.db.query<any[]>(`SELECT * FROM crm_events WHERE is_custom = 0`),
      this.db.query<any[]>(
        `SELECT * FROM crm_events WHERE is_custom = 1 AND event_date BETWEEN ? AND ? ORDER BY event_date ASC`,
        [startStr, endStr],
      ),
    ]);
    const overrideByKey = new Map<string, any>();
    for (const row of overrideRows) {
      if (row.event_key) {
        overrideByKey.set(String(row.event_key), row);
      }
    }

    // Group non-custom events by (event_date, canonicalKey) so global + multi-country duplicates merge
    const rawGroups = new Map<
      string,
      {
        event_date: string;
        canonicalKey: string;
        globalItem: {
          title: string;
          suggested_subject: string;
          notes: string | null;
        } | null;
        countryItems: Array<{
          country: string;
          singleRuleKey: string;
          title: string;
          category: EventCategory;
          account_count: number;
          suggested_subject: string;
        }>;
      }
    >();

    const ensureGroup = (event_date: string, canonicalKey: string) => {
      const gk = `${event_date}|${canonicalKey}`;
      if (!rawGroups.has(gk)) {
        rawGroups.set(gk, {
          event_date,
          canonicalKey,
          globalItem: null,
          countryItems: [],
        });
      }
      return rawGroups.get(gk)!;
    };

    // 1. Country holidays for countries where the user has visible accounts
    for (const [country, cnt] of countryCountMap.entries()) {
      const items = this.buildCountryEvents(country, cnt, years);
      for (const item of items) {
        if (item.event_date < startStr || item.event_date > endStr) continue;
        const grp = ensureGroup(item.event_date, item.canonicalKey);
        if (!grp.countryItems.some((c) => c.country === item.country)) {
          grp.countryItems.push({
            country: item.country,
            singleRuleKey: item.singleRuleKey,
            title: item.title,
            category: item.category,
            account_count: item.account_count,
            suggested_subject: item.suggested_subject,
          });
        }
      }
    }

    // 2. Global International Days (absorbs matching country holidays on the same date)
    for (const yr of years) {
      for (const g of getInternationalDays(yr)) {
        if (g.date < startStr || g.date > endStr) continue;
        const canonicalKey = canonicalEventKey(g.title);
        const grp = ensureGroup(g.date, canonicalKey);
        grp.globalItem = {
          title: g.title,
          suggested_subject: g.subject,
          notes: 'Global observance — relevant across all customer regions',
        };
      }
    }

    const candidates: CrmEventItem[] = [];

    for (const grp of rawGroups.values()) {
      const eventDateObj = new Date(`${grp.event_date}T00:00:00`);
      const daysUntil = Math.round((eventDateObj.getTime() - today.getTime()) / 86_400_000);

      if (grp.globalItem) {
        const ruleKey = `rule:intl:${grp.canonicalKey}`;
        const ov = overrideByKey.get(ruleKey);
        const effectiveCat: EventCategory = ov ? ov.category : 'INTERNATIONAL';
        candidates.push({
          id: ov ? Number(ov.id) : null,
          event_key: ruleKey,
          title: ov?.title || grp.globalItem.title,
          country: 'GLOBAL',
          countries: ['GLOBAL'],
          event_date: grp.event_date,
          days_until: daysUntil,
          category: effectiveCat,
          default_category: 'INTERNATIONAL',
          account_count: totalVisibleAccounts,
          suggested_subject: ov?.suggested_subject || grp.globalItem.suggested_subject,
          notes: ov?.notes || grp.globalItem.notes,
          is_custom: false,
          is_overridden: Boolean(ov),
        });
        continue;
      }

      if (grp.countryItems.length === 0) continue;

      const sortedCountries = [...grp.countryItems].sort(
        (a, b) => b.account_count - a.account_count,
      );
      const countriesList = sortedCountries.map((c) => c.country);
      const isGrouped = countriesList.length > 1;
      const ruleKey = isGrouped
        ? `rule:grp:${grp.canonicalKey}`
        : sortedCountries[0].singleRuleKey;
      const defaultCat: EventCategory = sortedCountries.some((c) => c.category === 'GREETING')
        ? 'GREETING'
        : 'OFFICE_CLOSED';
      const ov =
        overrideByKey.get(ruleKey) ||
        (isGrouped ? null : overrideByKey.get(sortedCountries[0].singleRuleKey));
      const effectiveCat: EventCategory = ov ? ov.category : defaultCat;
      const totalAcct = sortedCountries.reduce((sum, c) => sum + c.account_count, 0);
      const primaryTitle = sortedCountries[0].title;

      candidates.push({
        id: ov ? Number(ov.id) : null,
        event_key: ruleKey,
        title: ov?.title || primaryTitle,
        country: countriesList.join(','),
        countries: countriesList,
        event_date: grp.event_date,
        days_until: daysUntil,
        category: effectiveCat,
        default_category: defaultCat,
        account_count: totalAcct,
        suggested_subject: ov?.suggested_subject || sortedCountries[0].suggested_subject,
        notes: ov?.notes || null,
        is_custom: false,
        is_overridden: Boolean(ov),
      });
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
      const countriesList = cname === 'GLOBAL' ? ['GLOBAL'] : cname.split(',').map((s) => s.trim()).filter(Boolean);
      const cnt =
        cname === 'GLOBAL'
          ? totalVisibleAccounts
          : countriesList.reduce((s, c) => s + (countryCountMap.get(c) || 0), 0);
      candidates.push({
        id: Number(row.id),
        event_key: row.event_key || `custom:${row.id}`,
        title: row.title,
        country: cname,
        countries: countriesList,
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
      if (filterCountry) {
        if (filterCountry === 'GLOBAL') {
          if (ev.country !== 'GLOBAL') return false;
        } else if (ev.country !== 'GLOBAL' && !ev.countries.includes(filterCountry)) {
          return false;
        }
      }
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

    const [overrideRows, customRows] = await Promise.all([
      this.db.query<any[]>(`SELECT * FROM crm_events WHERE is_custom = 0`),
      this.db.query<any[]>(
        `SELECT * FROM crm_events WHERE is_custom = 1 AND event_date BETWEEN ? AND ? AND (country = ? OR country = 'GLOBAL')`,
        [startStr, endStr, clean],
      ),
    ]);
    const overrideByKey = new Map<string, any>();
    for (const r of overrideRows) {
      if (r.event_key) overrideByKey.set(String(r.event_key), r);
    }

    const results: any[] = [];
    for (const item of this.buildCountryEvents(clean, 1, years)) {
      if (item.event_date < startStr || item.event_date > endStr) continue;
      const ov =
        overrideByKey.get(`rule:grp:${item.canonicalKey}`) ||
        overrideByKey.get(item.singleRuleKey);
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

    for (const r of customRows) {
      if (r.category === 'HIDDEN' || r.category === 'OFFICE_CLOSED') continue;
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
    const country = String(body?.country || 'GLOBAL').trim().slice(0, 80);
    const rawDate = String(body?.event_date || '').slice(0, 10);
    const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : toIsoDate(new Date());
    const category = body?.category as EventCategory;

    if (!eventKey || !title) {
      throw new BadRequestException('event_key and title are required.');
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
        eventKey.slice(0, 180),
        title.slice(0, 200),
        country,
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
    if (!Number.isFinite(id) || id <= 0) {
      throw new BadRequestException('Invalid event ID.');
    }
    const rows = await this.db.query<any[]>(
      `SELECT id, is_custom FROM crm_events WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!rows?.[0]) {
      throw new BadRequestException('Event not found.');
    }
    if (!rows[0].is_custom) {
      throw new BadRequestException('Only custom events can be deleted. Built-in holidays can be hidden instead.');
    }
    await this.db.execute(`DELETE FROM crm_events WHERE id = ? AND is_custom = 1`, [id]);
    return { ok: true };
  }

  async generateHolidayGreeting(
    user: CrmAuthUser,
    body: {
      eventTitle: string;
      country?: string;
      tone?: 'warm' | 'formal' | 'short';
      customerType?: string;
      currentSubject?: string;
      currentBodyText?: string;
      refinementInstruction?: string;
    },
  ) {
    const eventTitle = String(body?.eventTitle || '').trim();
    const refinementInstruction = String(body?.refinementInstruction || '').trim();
    if (!eventTitle && !refinementInstruction) {
      throw new BadRequestException('Please enter a holiday or event name.');
    }
    const country = String(body?.country || '').trim();
    const tone =
      body?.tone === 'formal' || body?.tone === 'short' ? body.tone : 'warm';
    const customerType = String(body?.customerType || '').trim();

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

    const toneGuidance =
      tone === 'formal'
        ? 'Tone: Executive, formal, respectful, suitable for senior B2B partners.'
        : tone === 'short'
          ? 'Tone: Brief and friendly (3-4 short lines total, easy to read at a glance).'
          : 'Tone: Warm, appreciative, and relationship-focused without being overly casual.';

    const prompt = refinementInstruction
      ? [
          `You are revising a B2B customer holiday greeting email on behalf of Earthfoam (Sri Lankan natural & organic latex foam manufacturer).`,
          eventTitle ? `Occasion: "${eventTitle}"` : '',
          country ? `Target Country/Region: "${country}"` : '',
          toneGuidance,
          `Current Subject: "${String(body?.currentSubject || '').trim()}"`,
          `Current Body:\n${String(body?.currentBodyText || '').trim()}`,
          ``,
          `User's Refinement Instruction: "${refinementInstruction}"`,
          ``,
          `Rules:`,
          `- Apply the user's instruction accurately while keeping the email warm, respectful, and B2B-appropriate.`,
          `- Preserve the exact merge tokens {{first_name}} and {{company_name}} naturally.`,
          `- Do NOT include a personal sign-off name or signature block (appended automatically).`,
          `- Return ONLY valid JSON:`,
          `{`,
          `  "subject": "Updated email subject line",`,
          `  "body_text": "Updated plain-text email body with clean line breaks."`,
          `}`,
        ]
          .filter(Boolean)
          .join('\n')
      : [
          `You are writing a B2B customer holiday greeting email on behalf of Earthfoam (Sri Lankan natural & organic latex foam manufacturer).`,
          `Occasion: "${eventTitle}"`,
          country ? `Target Country/Region: "${country}"` : 'Audience: Global B2B customers and prospects',
          customerType ? `Customer Segment: ${customerType}` : '',
          toneGuidance,
          `Rules:`,
          `- Culturally respectful and authentic (no salesy pushiness — focus on goodwill and partnership).`,
          `- Open with "Dear {{first_name}}," and naturally include "{{company_name}}" once in the message (e.g. "Wishing you and everyone at {{company_name}} a..."). Use the exact tokens {{first_name}} and {{company_name}}.`,
          `- Do NOT include a personal sign-off name or signature block (our email app appends the rep's signature automatically).`,
          `- Return ONLY valid JSON:`,
          `{`,
          `  "subject": "Clean, professional email subject line (e.g. Warm Wishes for ... from Earthfoam)",`,
          `  "body_text": "Plain-text greeting email body starting with Dear {{first_name}}, with clean line breaks."`,
          `}`,
        ]
          .filter(Boolean)
          .join('\n');

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const quotaSlot = await reserveDailyTextAiQuota(this.db, user, 'GREETING_TEXT', eventTitle || null);

    let rawText = '';
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        console.error('[Gemini Greeting] HTTP error:', resp.status, errBody.slice(0, 300));
        throw new BadRequestException(`Gemini AI request failed (${resp.status}).`);
      }
      const payload: any = await resp.json();
      rawText =
        payload?.candidates?.[0]?.content?.parts
          ?.map((p: any) => p?.text || '')
          .join('')
          .trim() || '';
    } catch (err: any) {
      await quotaSlot.release();
      if (err instanceof BadRequestException) throw err;
      console.error('[Gemini Greeting] Fetch error:', err?.message || err);
      throw new BadRequestException('Failed to generate greeting with Gemini AI.');
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      await quotaSlot.release();
      throw new BadRequestException('Gemini AI returned an unexpected format. Please try again.');
    }

    const subject = String(parsed?.subject || `Warm Wishes for ${eventTitle} from Earthfoam`).trim();
    const bodyText = String(parsed?.body_text || '').trim();
    const bodyHtml = bodyText
      .split(/\n{2,}/)
      .map((para) => `<p>${para.replace(/\n/g, '<br />')}</p>`)
      .join('');

    return { subject, body_text: bodyText, body_html: bodyHtml, model };
  }

  private async ensureGreetingCardTables() {
    if (this.greetingCardTablesReady) return;
    await this.db.execute(
      `CREATE TABLE IF NOT EXISTS crm_event_greeting_cards (
         cache_key VARCHAR(180) NOT NULL PRIMARY KEY,
         event_title VARCHAR(200) NOT NULL,
         style VARCHAR(32) NOT NULL,
         aspect_ratio VARCHAR(16) NOT NULL,
         mime_type VARCHAR(64) NOT NULL,
         image_base64 LONGTEXT NOT NULL,
         model VARCHAR(64) NULL,
         created_by INT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
       )`,
    );
    await this.db.execute(
      `CREATE TABLE IF NOT EXISTS crm_ai_usage_logs (
         id INT AUTO_INCREMENT PRIMARY KEY,
         user_id INT NOT NULL,
         feature VARCHAR(40) NOT NULL,
         cache_key VARCHAR(180) NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_ai_usage_user_feat (user_id, feature, created_at),
         INDEX idx_ai_usage_feat_dt (feature, created_at)
       )`,
    );
    this.greetingCardTablesReady = true;
  }

  async getGreetingCardQuota(user: CrmAuthUser) {
    await this.ensureGreetingCardTables();
    const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
    const userLimit = isAdmin ? 5 : 2;
    const orgLimit = 5;

    const [userRows, orgRows] = await Promise.all([
      this.db.query<any[]>(
        `SELECT COUNT(*) AS cnt FROM crm_ai_usage_logs
         WHERE user_id = ? AND feature = 'GREETING_CARD' AND created_at >= CURDATE()`,
        [user.id],
      ),
      this.db.query<any[]>(
        `SELECT COUNT(*) AS cnt FROM crm_ai_usage_logs
         WHERE feature = 'GREETING_CARD' AND created_at >= CURDATE()`,
      ),
    ]);

    const userUsed = Number(userRows?.[0]?.cnt || 0);
    const orgUsed = Number(orgRows?.[0]?.cnt || 0);
    const userRemaining = Math.max(0, userLimit - userUsed);
    const orgRemaining = Math.max(0, orgLimit - orgUsed);

    return {
      user_used: userUsed,
      user_limit: userLimit,
      user_remaining: Math.min(userRemaining, orgRemaining),
      org_used: orgUsed,
      org_limit: orgLimit,
      org_remaining: orgRemaining,
    };
  }

  private loadLatexReferenceBase64(): string | null {
    const candidates = [
      path.resolve(__dirname, '../../assets/earthfoam-latex-ref.webp'),
      path.resolve(process.cwd(), 'assets/earthfoam-latex-ref.webp'),
      path.resolve(process.cwd(), 'backend/assets/earthfoam-latex-ref.webp'),
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) {
          return fs.readFileSync(p).toString('base64');
        }
      } catch {
        // try next candidate
      }
    }
    return null;
  }

  private async createArtDirectorPrompt(params: {
    apiKey: string;
    eventTitle: string;
    country: string;
    style: 'cultural' | 'brand_twist';
    aspectRatio: '1:1' | '16:9';
    languageMode?: 'english' | 'bilingual';
    customNote: string;
  }): Promise<{ concept: string; imagePrompt: string }> {
    const textModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const currentYear = new Date().getFullYear();
    const isBilingual = params.languageMode === 'bilingual';
    const directorPrompt = [
      `You are an award-winning luxury B2B advertising Art Director for Earthfoam (Sri Lankan manufacturer of GOLS-certified organic natural latex foam).`,
      `Use Google Search to check authentic cultural symbols, colors, and ${currentYear}/${currentYear + 1} themes (like the exact Lunar zodiac animal if applicable) for "${params.eventTitle}"${params.country ? ` (${params.country})` : ''}.`,
      ``,
      `Design ONE profound, minimalist, agency-grade studio photography or editorial concept using the **Rule of Three**:`,
      `1. ONE clean surface/backdrop (e.g. matte black slate, deep ocean blue, warm cream linen, or twilight navy).`,
      `2. ONE hero focal object (${
        params.style === 'brand_twist'
          ? 'Earthfoam perforated cream natural latex foam sheet/roll or latex block interacting cleverly with the holiday'
          : 'a single iconic, tasteful cultural object or architectural motif'
      }).`,
      `3. ONE subtle natural/holiday accent (e.g. fresh green rubber-tree leaves, a single glowing brass lantern, or subtle gold foil).`,
      params.customNote ? `User creative direction: ${params.customNote}` : '',
      ``,
      `PROFOUND EDITORIAL COPY:`,
      isBilingual
        ? `- Craft a memorable 2-line holiday headline pairing authentic local native script (e.g. 新年快樂, සුභ අලුත් අවුරුද්දක් වේවා, عيد مبارك, Frohe Festtage) WITH crisp English (max 8 words total) in clean high-contrast editorial typography.`
        : `- Craft a memorable, poetic, or clever 2-line holiday headline in English (max 8 words total, e.g. "Unroll a brand new year / Happy New Year ${currentYear + 1}") in clean high-contrast sans-serif or editorial serif typography.`,
      ``,
      `STUDIO PHOTOGRAPHY SPECS & BANS:`,
      `- Specify medium-format studio lighting (soft directional side-light, natural matte shadows), 90-degree overhead flat-lay or clean minimalist editorial angle, and 35-45% calm negative space.`,
      `- Composition: ${params.aspectRatio === '16:9' ? '16:9 wide banner' : '1:1 square postcard'} with uncluttered space in the bottom-right corner for our logo overlay.`,
      `- STRICTLY BAN AI SLOP: NO sparkles, NO lens flares, NO glossy 3D plastic, NO floating confetti, NO busy bokeh bursts, NO cartoon clipart, NO mixed holiday symbols.`,
      `- CRITICAL: Strictly NO company logo, NO brand name "Earthfoam", NO watermarks anywhere in the image.`,
      `- Return ONLY valid JSON (no markdown commentary):`,
      `{`,
      `  "concept": "1 concise sentence describing the creative concept and headline.",`,
      `  "image_prompt": "Detailed 4-sentence studio photography prompt specifying surface, hero, accent, lighting, negative space, the exact 2-line headline typography, and zero logos/AI slop."`,
      `}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          textModel,
        )}:generateContent?key=${encodeURIComponent(params.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: directorPrompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.45 },
          }),
        },
      );
      if (resp.ok) {
        const data: any = await resp.json();
        const raw =
          data?.candidates?.[0]?.content?.parts
            ?.map((p: any) => p?.text || '')
            .join('')
            .trim() || '';
        const stripped = raw
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        const start = stripped.indexOf('{');
        const end = stripped.lastIndexOf('}');
        const jsonStr = start >= 0 && end > start ? stripped.slice(start, end + 1) : stripped;
        const parsed = JSON.parse(jsonStr);
        if (parsed?.image_prompt) {
          return {
            concept: String(parsed.concept || ''),
            imagePrompt: `${String(parsed.image_prompt)} Strictly no sparkles, no clipart, no company logo, no brand name "Earthfoam", and no watermarks; keep bottom-right corner uncluttered.`,
          };
        }
      }
    } catch {
      // Fall back to deterministic studio prompt below
    }

    return {
      concept: `Minimalist studio visual for ${params.eventTitle}`,
      imagePrompt: `Minimalist luxury studio photography celebrating ${params.eventTitle}${
        params.country ? ` in ${params.country}` : ''
      }. Rule of three: one matte architectural surface, one clean focal subject with soft directional side-lighting and natural shadows, and one subtle natural accent. 40% calm negative space. Clean editorial typography reading "${params.eventTitle}". Uncluttered bottom-right corner. Strictly no sparkles, no confetti, no clipart, no company logo, no brand name.`,
    };
  }

  async listSavedGreetingCards(limitRaw?: number, offsetRaw?: number) {
    await this.ensureGreetingCardTables();
    const limit = Math.max(1, Math.min(12, Math.floor(Number(limitRaw) || 8)));
    const offset = Math.max(0, Math.floor(Number(offsetRaw) || 0));

    const [countRows, rows] = await Promise.all([
      this.db.query<any[]>(`SELECT COUNT(*) AS cnt FROM crm_event_greeting_cards`),
      this.db.query<any[]>(
        `SELECT cache_key, event_title, style, aspect_ratio, mime_type, image_base64, model, created_at
         FROM crm_event_greeting_cards
         ORDER BY created_at DESC
         LIMIT ${limit} OFFSET ${offset}`,
      ),
    ]);

    const total = Number(countRows?.[0]?.cnt || 0);
    const cards = (rows || []).map((r) => ({
      cache_key: r.cache_key,
      event_title: r.event_title,
      style: r.style,
      aspect_ratio: r.aspect_ratio,
      model: r.model,
      created_at: r.created_at,
      image_data_url: `data:${r.mime_type};base64,${r.image_base64}`,
    }));

    return {
      cards,
      total,
      limit,
      offset,
      has_more: offset + cards.length < total,
    };
  }

  async pitchGreetingCardConcepts(
    user: CrmAuthUser,
    body: {
      eventTitle: string;
      country?: string;
      style?: 'cultural' | 'brand_twist';
      aspectRatio?: '1:1' | '16:9';
      languageMode?: 'english' | 'bilingual';
      customNote?: string;
    },
  ) {
    const eventTitle = String(body?.eventTitle || '').trim() || 'Holiday Greetings';
    const country = String(body?.country || '').trim();
    const style: 'cultural' | 'brand_twist' =
      body?.style === 'brand_twist' ? 'brand_twist' : 'cultural';
    const aspectRatio: '1:1' | '16:9' = body?.aspectRatio === '16:9' ? '16:9' : '1:1';
    const isBilingual = body?.languageMode === 'bilingual';
    const customNote = String(body?.customNote || '').trim();
    const intent = validateAiBusinessIntent(customNote, 'greeting');
    if (!intent.allowed) {
      await logSecurityEvent(this.db, {
        eventType: 'AI_OFF_TOPIC_BLOCKED',
        severity: 'WARNING',
        actorUserId: user.id,
        actorEmail: user.email,
        targetType: 'AI_GREETING_CONCEPTS',
        targetLabel: customNote.slice(0, 200),
        details: { event: eventTitle, reason: intent.reason },
      });
      throw new BadRequestException(intent.reason);
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }
    const textModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const currentYear = new Date().getFullYear();

    const prompt = [
      `You are an award-winning luxury B2B advertising Art Director for Earthfoam (Sri Lankan manufacturer of GOLS-certified organic natural latex foam).`,
      `Use Google Search to verify authentic cultural motifs and ${currentYear}/${currentYear + 1} themes for "${eventTitle}"${country ? ` (${country})` : ''}.`,
      `Pitch 3 DISTINCT, agency-grade studio photography or editorial greeting card concepts.`,
      `Style mode: ${style === 'brand_twist' ? 'Earthfoam Brand Twist (incorporate natural perforated latex foam, rubber-tree leaves, or export shipping creatively)' : 'Festive Cultural (pure, refined cultural luxury aesthetic)'}.`,
      customNote ? `User direction: ${customNote}` : '',
      ``,
      `Each concept MUST follow the Rule of Three (1 clean surface · 1 hero object · 1 subtle accent), 35-45% negative space, uncluttered bottom-right corner for logo overlay, and NO AI slop/clipart/sparkles/logos.`,
      isBilingual
        ? `Include authentic local native script + English in each headline.`
        : `Use crisp, poetic English copy (max 8 words) in each headline.`,
      ``,
      `Return ONLY valid JSON:`,
      `{`,
      `  "concepts": [`,
      `    {`,
      `      "id": "1",`,
      `      "title": "Short 2-4 word concept name",`,
      `      "headline": "The exact 1-2 line holiday headline to render",`,
      `      "concept": "1 concise sentence describing the visual.",`,
      `      "image_prompt": "Detailed 4-sentence studio photography prompt with surface, hero, accent, lighting, negative space, exact headline typography, and zero logos/AI slop."`,
      `    }`,
      `  ]`,
      `}`,
    ]
      .filter(Boolean)
      .join('\n');

    const quotaSlot = await reserveDailyTextAiQuota(this.db, user, 'GREETING_CONCEPTS', eventTitle);

    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          textModel,
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.6 },
          }),
        },
      );
      if (!resp.ok) {
        throw new BadRequestException(`Failed to pitch concepts (${resp.status}).`);
      }
      const data: any = await resp.json();
      const raw =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: any) => p?.text || '')
          .join('')
          .trim() || '';
      const stripped = raw
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const start = stripped.indexOf('{');
      const end = stripped.lastIndexOf('}');
      const parsed = JSON.parse(start >= 0 && end > start ? stripped.slice(start, end + 1) : stripped);
      const concepts = Array.isArray(parsed?.concepts) ? parsed.concepts.slice(0, 3) : [];
      return { concepts, aspectRatio, style };
    } catch (err: any) {
      await quotaSlot.release();
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException('Could not generate concepts. Please try again.');
    }
  }

  async generateHolidayGreetingCard(
    user: CrmAuthUser,
    body: {
      eventTitle: string;
      country?: string;
      style?: 'cultural' | 'brand_twist';
      aspectRatio?: '1:1' | '16:9';
      languageMode?: 'english' | 'bilingual';
      customNote?: string;
      forceRefresh?: boolean;
      refinementInstruction?: string;
      previousImageDataUrl?: string;
      previousCacheKey?: string;
      previousConcept?: string;
      selectedConcept?: string;
      selectedImagePrompt?: string;
      referenceImageDataUrl?: string;
    },
  ) {
    const eventTitle = String(body?.eventTitle || '').trim();
    const refinementInstruction = String(body?.refinementInstruction || '').trim();
    const hasRefUpload = Boolean(body?.referenceImageDataUrl);
    if (!eventTitle && !refinementInstruction && !hasRefUpload && !body?.selectedImagePrompt) {
      throw new BadRequestException('Please enter a holiday or event name.');
    }

    const style: 'cultural' | 'brand_twist' =
      body?.style === 'brand_twist' ? 'brand_twist' : 'cultural';
    const aspectRatio: '1:1' | '16:9' = body?.aspectRatio === '16:9' ? '16:9' : '1:1';
    const languageMode: 'english' | 'bilingual' =
      body?.languageMode === 'bilingual' ? 'bilingual' : 'english';
    const customNote = String(body?.customNote || '').trim();
    const combinedUserPrompt = [customNote, refinementInstruction].filter(Boolean).join(' · ');
    const intent = validateAiBusinessIntent(combinedUserPrompt, 'greeting');
    if (!intent.allowed) {
      await logSecurityEvent(this.db, {
        eventType: 'AI_OFF_TOPIC_BLOCKED',
        severity: 'WARNING',
        actorUserId: user.id,
        actorEmail: user.email,
        targetType: 'AI_GREETING_CARD',
        targetLabel: combinedUserPrompt.slice(0, 200),
        details: { event: eventTitle, reason: intent.reason },
      });
      throw new BadRequestException(intent.reason);
    }
    await logSecurityEvent(this.db, {
      eventType: 'AI_GREETING_CARD',
      severity: 'INFO',
      actorUserId: user.id,
      actorEmail: user.email,
      targetType: 'AI_GREETING_CARD',
      targetLabel: eventTitle || 'Holiday Card',
      details: combinedUserPrompt ? { note: combinedUserPrompt.slice(0, 200) } : null,
    });
    const country = String(body?.country || '').trim();
    const year = new Date().getFullYear();

    const normEvent = (eventTitle || 'holiday')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 90);
    const baseCacheKey = `${normEvent || 'holiday'}|${year}|${style}|${aspectRatio}`;
    const isCustomVariant = Boolean(
      customNote || refinementInstruction || body?.selectedImagePrompt || hasRefUpload,
    );
    const cacheKey = isCustomVariant
      ? `${baseCacheKey}|v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`.slice(0, 180)
      : baseCacheKey;

    await this.ensureGreetingCardTables();

    if (!body?.forceRefresh && !isCustomVariant) {
      const cachedRows = await this.db.query<any[]>(
        `SELECT mime_type, image_base64, model FROM crm_event_greeting_cards WHERE cache_key = ? LIMIT 1`,
        [baseCacheKey],
      );
      if (cachedRows?.[0]?.image_base64) {
        const quota = await this.getGreetingCardQuota(user);
        return {
          cached: true,
          cache_key: baseCacheKey,
          image_data_url: `data:${cachedRows[0].mime_type};base64,${cachedRows[0].image_base64}`,
          concept: body?.previousConcept || undefined,
          model: cachedRows[0].model,
          quota,
        };
      }
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new BadRequestException('Gemini API key is not configured on the server.');
    }
    const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-3-pro-image';

    // Atomically reserve a daily quota slot before calling Gemini so parallel requests cannot bypass the cap.
    const reservationId = await this.withGreetingCardLock(async () => {
      const quota = await this.getGreetingCardQuota(user);
      if (quota.org_remaining <= 0) {
        throw new HttpException(
          `Daily organization limit reached (${quota.org_limit}/${quota.org_limit} images used today). You can still edit text on existing cards or try again tomorrow.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (quota.user_remaining <= 0) {
        throw new HttpException(
          `Your daily image limit is reached (${quota.user_limit}/${quota.user_limit} used today). You can still edit text on existing cards or try again tomorrow.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const ins: any = await this.db.execute(
        `INSERT INTO crm_ai_usage_logs (user_id, feature, cache_key) VALUES (?, 'GREETING_CARD', ?)`,
        [user.id, cacheKey],
      );
      return Number(ins?.insertId || 0);
    });

    try {
      let concept = String(body?.previousConcept || '').trim();
      const requestParts: any[] = [];

      if (refinementInstruction) {
        let prevMime = '';
        let prevData = '';
        const lookupKey = String(body?.previousCacheKey || baseCacheKey || '').trim();
        if (lookupKey) {
          const prevRows = await this.db.query<any[]>(
            `SELECT mime_type, image_base64 FROM crm_event_greeting_cards WHERE cache_key = ? LIMIT 1`,
            [lookupKey],
          );
          if (prevRows?.[0]?.image_base64) {
            prevMime = String(prevRows[0].mime_type || 'image/png');
            prevData = String(prevRows[0].image_base64);
          }
        }
        if (!prevData && body?.previousImageDataUrl) {
          const match = String(body.previousImageDataUrl).match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            prevMime = match[1];
            prevData = match[2];
          }
        }
        if (prevData) {
          requestParts.push({
            inlineData: { mimeType: prevMime || 'image/png', data: prevData },
          });
        }
        requestParts.push({
          text: [
            `Refine this luxury B2B holiday greeting card image according to the user's instruction: "${refinementInstruction}".`,
            `Keep the minimalist, agency-grade studio photography aesthetic, clean editorial holiday typography, and uncluttered negative space in the bottom-right corner.`,
            `CRITICAL: Strictly NO company logo, NO brand name "Earthfoam", and NO watermarks anywhere in the image.`,
          ].join(' '),
        });
        concept = concept
          ? `${concept} (Refined: ${refinementInstruction})`
          : `Refined: ${refinementInstruction}`;
      } else if (hasRefUpload && body?.referenceImageDataUrl) {
        const refMatch = String(body.referenceImageDataUrl).match(/^data:([^;]+);base64,(.+)$/);
        if (refMatch) {
          requestParts.push({
            inlineData: { mimeType: refMatch[1], data: refMatch[2] },
          });
        }
        if (style === 'brand_twist') {
          const latexRef = this.loadLatexReferenceBase64();
          if (latexRef) {
            requestParts.push({
              inlineData: { mimeType: 'image/webp', data: latexRef },
            });
          }
        }
        concept = customNote
          ? `Adapted from inspiration: ${customNote}`
          : `Adapted from uploaded inspiration for ${eventTitle || 'Earthfoam'}`;
        requestParts.push({
          text: [
            `Use the uploaded sample holiday image as creative & mood inspiration to design a clean, agency-grade ${aspectRatio === '16:9' ? '16:9 wide banner' : '1:1 square postcard'} greeting card for Earthfoam (natural organic latex foam manufacturer) celebrating "${eventTitle || 'Holiday Greetings'}"${country ? ` (${country})` : ''}.`,
            style === 'brand_twist'
              ? `Cater it for Earthfoam by incorporating realistic perforated cream natural latex foam or rubber-tree leaves (using the attached latex material reference if provided).`
              : `Keep the refined festive aesthetic and authentic colors.`,
            languageMode === 'bilingual'
              ? `Use bilingual local native script + English editorial typography.`
              : `Use crisp, poetic English editorial typography.`,
            customNote ? `User instruction: "${customNote}".` : '',
            `Remove any third-party logos, watermarks, or cluttered clipart from the inspiration. Leave the bottom-right corner uncluttered for Earthfoam's logo overlay. Strictly NO brand name "Earthfoam" or logos in the generated image.`,
          ]
            .filter(Boolean)
            .join(' '),
        });
      } else if (body?.selectedImagePrompt) {
        concept = String(body.selectedConcept || `Custom concept for ${eventTitle}`).trim();
        const promptWithGuards = `${String(body.selectedImagePrompt)} Keep bottom-right corner uncluttered. Strictly no sparkles, no clipart, no company logo, no brand name "Earthfoam", and no watermarks.`;
        if (style === 'brand_twist') {
          const latexRef = this.loadLatexReferenceBase64();
          if (latexRef) {
            requestParts.push({
              inlineData: { mimeType: 'image/webp', data: latexRef },
            });
            requestParts.push({
              text: `Use the attached photograph solely as a material texture reference for Earthfoam's authentic cream perforated pin-core natural latex foam and fresh green rubber-tree leaves (do not copy any embossed logo text). ${promptWithGuards}`,
            });
          } else {
            requestParts.push({ text: promptWithGuards });
          }
        } else {
          requestParts.push({ text: promptWithGuards });
        }
      } else {
        const directed = await this.createArtDirectorPrompt({
          apiKey,
          eventTitle: eventTitle || 'Holiday Greetings',
          country,
          style,
          aspectRatio,
          languageMode,
          customNote,
        });
        concept = directed.concept;
        if (style === 'brand_twist') {
          const latexRef = this.loadLatexReferenceBase64();
          if (latexRef) {
            requestParts.push({
              inlineData: { mimeType: 'image/webp', data: latexRef },
            });
            requestParts.push({
              text: `Use the attached photograph solely as a material texture reference for Earthfoam's authentic cream perforated pin-core natural latex foam and fresh green rubber-tree leaves (do not copy any embossed logo text). ${directed.imagePrompt}`,
            });
          } else {
            requestParts.push({ text: directed.imagePrompt });
          }
        } else {
          requestParts.push({ text: directed.imagePrompt });
        }
      }

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      let mimeType = 'image/png';
      let imageBase64 = '';
      try {
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: requestParts }],
            generationConfig: {
              responseModalities: ['IMAGE'],
            },
          }),
        });

        if (!resp.ok) {
          const errBody = await resp.text().catch(() => '');
          console.error('[Gemini Image] HTTP error:', resp.status, errBody.slice(0, 400));
          throw new BadRequestException(
            `Image generation failed (${resp.status}). Please try again.`,
          );
        }

        const payload: any = await resp.json();
        const parts: any[] = payload?.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find((p) => p?.inlineData?.data);
        if (!imgPart?.inlineData?.data) {
          throw new BadRequestException('Gemini did not return an image. Please try again.');
        }
        mimeType = String(imgPart.inlineData.mimeType || 'image/png');
        imageBase64 = String(imgPart.inlineData.data);
      } catch (err: any) {
        if (err instanceof BadRequestException || err instanceof HttpException) throw err;
        console.error('[Gemini Image] Fetch error:', err?.message || err);
        throw new BadRequestException('Failed to reach Gemini Image service.');
      }

      await this.db.execute(
        `INSERT INTO crm_event_greeting_cards
           (cache_key, event_title, style, aspect_ratio, mime_type, image_base64, model, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           mime_type = VALUES(mime_type),
           image_base64 = VALUES(image_base64),
           model = VALUES(model),
           created_by = VALUES(created_by),
           created_at = CURRENT_TIMESTAMP`,
        [
          cacheKey,
          (eventTitle || 'Holiday').slice(0, 200),
          style,
          aspectRatio,
          mimeType,
          imageBase64,
          model,
          user.id,
        ],
      );

      const updatedQuota = await this.getGreetingCardQuota(user);

      return {
        cached: false,
        cache_key: cacheKey,
        image_data_url: `data:${mimeType};base64,${imageBase64}`,
        concept,
        model,
        quota: updatedQuota,
      };
    } catch (err) {
      if (reservationId > 0) {
        await this.db
          .execute(`DELETE FROM crm_ai_usage_logs WHERE id = ?`, [reservationId])
          .catch(() => {});
      }
      throw err;
    }
  }
}
