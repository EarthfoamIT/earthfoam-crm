export type AccessLevel = 'NONE' | 'VIEW' | 'EDIT' | 'FULL';
export type CrmModuleKey = 'companies' | 'people' | 'opportunities' | 'campaigns';
export type UserPermissions = Record<CrmModuleKey, AccessLevel>;

const ACCESS_RANK: Record<AccessLevel, number> = {
  NONE: 0,
  VIEW: 1,
  EDIT: 2,
  FULL: 3,
};

export const DEFAULT_PERMISSIONS: UserPermissions = {
  companies: 'FULL',
  people: 'FULL',
  opportunities: 'FULL',
  campaigns: 'FULL',
};

export function parseUserPermissions(
  role: string | undefined,
  rawJson?: string | null,
): UserPermissions {
  if (role === 'SUPER_ADMIN' || role === 'DIVISION_ADMIN') {
    return { ...DEFAULT_PERMISSIONS };
  }
  const base: UserPermissions = { ...DEFAULT_PERMISSIONS };
  if (!rawJson) return base;
  try {
    const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    if (!parsed || typeof parsed !== 'object') return base;
    for (const mod of ['companies', 'people', 'opportunities', 'campaigns'] as CrmModuleKey[]) {
      const val = parsed[mod];
      if (val === 'NONE' || val === 'VIEW' || val === 'EDIT' || val === 'FULL') {
        base[mod] = val;
      }
    }
  } catch {
    // ignore malformed JSON and fall back to defaults
  }
  return base;
}

export function hasModuleAccess(
  user: CrmAuthUser | undefined,
  module: CrmModuleKey,
  minLevel: AccessLevel,
): boolean {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN') return true;
  const current = user.permissions?.[module] ?? 'FULL';
  return ACCESS_RANK[current] >= ACCESS_RANK[minLevel];
}

export interface CrmAuthUser {
  id: number;
  email: string;
  full_name: string;
  role: 'SUPER_ADMIN' | 'DIVISION_ADMIN' | 'MANAGER' | 'REP';
  erp_company_id: number | null;
  erp_user_id: number | null;
  managed_regions: string | null;
  managed_countries: string | null;
  teamIds: number[];
  permissions?: UserPermissions;
}

const BLOCKED_COMPANY_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'hotmail.com',
  'hotmail.co.uk',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'earthfoam.com',
  'earthfoam.lk',
  'hexagonasia.com',
  'sltnet.lk',
]);

export const INTERNAL_STAFF_DOMAINS = new Set([
  'earthfoam.com',
  'earthfoam.lk',
  'hexagonasia.com',
]);

export function sanitizeHttpUrl(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return null;
}

export function isInternalStaffEmail(
  email: string | null | undefined,
  crmUserEmails?: Set<string>,
): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !clean.includes('@')) return false;
  if (crmUserEmails && crmUserEmails.has(clean)) return true;
  const domain = clean.split('@').pop() || '';
  return INTERNAL_STAFF_DOMAINS.has(domain);
}

export function isAdminRole(role?: string | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'DIVISION_ADMIN';
}

export function emailPrivacySql(user: CrmAuthUser, alias = 'e'): string {
  return isAdminRole(user?.role) ? '1=1' : `${alias}.is_private = 0`;
}

export function normalizeCompanyName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/\b(private|pvt|limited|ltd|incorporated|inc|corporation|corp|company|co|llc|plc)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function sanitizeEmailDomains(raw: string | null | undefined): {
  valid: string;
  blocked: string[];
} {
  const parts = String(raw || '')
    .split(',')
    .map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/^@/, '')
        .split('/')[0]
        .split(':')[0],
    )
    .filter(Boolean);

  const valid: string[] = [];
  const blocked: string[] = [];
  for (const d of parts) {
    if (BLOCKED_COMPANY_DOMAINS.has(d)) {
      blocked.push(d);
    } else if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) && !valid.includes(d)) {
      valid.push(d);
    }
  }
  return { valid: valid.join(','), blocked };
}

export function splitCsv(val: string | null | undefined): string[] {
  return String(val || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function buildCompanyVisibilityWhere(
  user: CrmAuthUser,
  alias = 'c',
  requestedDivision?: number | null,
): { sql: string; params: any[] } {
  const clauses: string[] = [`${alias}.deleted_at IS NULL`];
  const params: any[] = [];

  if (user.role === 'SUPER_ADMIN') {
    if (requestedDivision === 3 || requestedDivision === 7) {
      clauses.push(`${alias}.erp_company_id = ?`);
      params.push(requestedDivision);
    }
    return { sql: clauses.join(' AND '), params };
  }

  // Non-Super Admin is strictly scoped to their division (3 or 7)
  const div = user.erp_company_id ?? 3;
  clauses.push(`${alias}.erp_company_id = ?`);
  params.push(div);

  if (user.role === 'DIVISION_ADMIN') {
    return { sql: clauses.join(' AND '), params };
  }

  const orParts: string[] = [
    `${alias}.visibility = 'ALL'`,
    `${alias}.created_by = ?`,
    `${alias}.sales_person_id = ?`,
    `${alias}.account_holder_id = ?`,
    `EXISTS (SELECT 1 FROM crm_company_access ca WHERE ca.company_id = ${alias}.id AND ca.user_id = ?)`,
  ];
  params.push(user.id, user.id, user.id, user.id);

  if (user.teamIds.length > 0) {
    const placeholders = user.teamIds.map(() => '?').join(',');
    orParts.push(`${alias}.team_id IN (${placeholders})`);
    params.push(...user.teamIds);
    orParts.push(
      `EXISTS (SELECT 1 FROM crm_company_access ca WHERE ca.company_id = ${alias}.id AND ca.team_id IN (${placeholders}))`,
    );
    params.push(...user.teamIds);
  }

  const regions = splitCsv(user.managed_regions);
  const countries = splitCsv(user.managed_countries);
  if (regions.length > 0) {
    orParts.push(`${alias}.region IN (${regions.map(() => '?').join(',')})`);
    params.push(...regions);
  }
  if (countries.length > 0) {
    orParts.push(`${alias}.country IN (${countries.map(() => '?').join(',')})`);
    params.push(...countries);
  }

  clauses.push(`(${orParts.join(' OR ')})`);
  return { sql: clauses.join(' AND '), params };
}

export function buildOpportunityVisibilityWhere(
  user: CrmAuthUser,
  oppAlias = 'o',
  compAlias = 'c',
  requestedDivision?: number | null,
): { sql: string; params: any[] } {
  const clauses: string[] = [`${oppAlias}.deleted_at IS NULL`];
  const params: any[] = [];

  if (user.role === 'SUPER_ADMIN') {
    if (requestedDivision === 3 || requestedDivision === 7) {
      clauses.push(`${oppAlias}.erp_company_id = ?`);
      params.push(requestedDivision);
    }
    return { sql: clauses.join(' AND '), params };
  }

  const div = user.erp_company_id ?? 3;
  clauses.push(`${oppAlias}.erp_company_id = ?`);
  params.push(div);

  if (user.role === 'DIVISION_ADMIN') {
    return { sql: clauses.join(' AND '), params };
  }

  const orParts: string[] = [
    `${oppAlias}.visibility = 'ALL'`,
    `${oppAlias}.created_by = ?`,
    `${oppAlias}.owner_id = ?`,
    `${compAlias}.sales_person_id = ?`,
    `${compAlias}.account_holder_id = ?`,
    `EXISTS (SELECT 1 FROM crm_opportunity_access oa WHERE oa.opportunity_id = ${oppAlias}.id AND oa.user_id = ?)`,
  ];
  params.push(user.id, user.id, user.id, user.id, user.id);

  if (user.teamIds.length > 0) {
    const placeholders = user.teamIds.map(() => '?').join(',');
    orParts.push(`${oppAlias}.team_id IN (${placeholders})`);
    params.push(...user.teamIds);
    orParts.push(
      `EXISTS (SELECT 1 FROM crm_opportunity_access oa WHERE oa.opportunity_id = ${oppAlias}.id AND oa.team_id IN (${placeholders}))`,
    );
    params.push(...user.teamIds);
  }

  const regions = splitCsv(user.managed_regions);
  const countries = splitCsv(user.managed_countries);
  if (regions.length > 0) {
    orParts.push(`${compAlias}.region IN (${regions.map(() => '?').join(',')})`);
    params.push(...regions);
  }
  if (countries.length > 0) {
    orParts.push(`${compAlias}.country IN (${countries.map(() => '?').join(',')})`);
    params.push(...countries);
  }

  clauses.push(`(${orParts.join(' OR ')})`);
  return { sql: clauses.join(' AND '), params };
}
