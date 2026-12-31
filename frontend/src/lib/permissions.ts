import type { CrmUser } from '@/context/AuthContext';

export type AccessLevel = 'NONE' | 'VIEW' | 'EDIT' | 'FULL';
export type CrmModuleKey = 'companies' | 'people' | 'opportunities' | 'campaigns';
export type UserPermissions = Record<CrmModuleKey, AccessLevel>;

const RANK: Record<AccessLevel, number> = {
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

export const ACCESS_PRESETS: Array<{
  id: string;
  label: string;
  permissions: UserPermissions;
}> = [
  {
    id: 'full',
    label: 'Full Access',
    permissions: {
      companies: 'FULL',
      people: 'FULL',
      opportunities: 'FULL',
      campaigns: 'FULL',
    },
  },
  {
    id: 'rep',
    label: 'Standard Rep (No Delete)',
    permissions: {
      companies: 'EDIT',
      people: 'EDIT',
      opportunities: 'EDIT',
      campaigns: 'EDIT',
    },
  },
  {
    id: 'readonly',
    label: 'Read-Only Viewer',
    permissions: {
      companies: 'VIEW',
      people: 'VIEW',
      opportunities: 'VIEW',
      campaigns: 'VIEW',
    },
  },
];

export const MODULE_ROWS: Array<{ key: CrmModuleKey; label: string; hint: string }> = [
  { key: 'companies', label: 'Companies', hint: 'Accounts, emails, contacts & imports' },
  { key: 'people', label: 'People', hint: 'Contact persons & exhibition leads' },
  { key: 'opportunities', label: 'Opportunities', hint: 'Deals, pipeline stages & notes' },
  { key: 'campaigns', label: 'Campaigns & Exports', hint: 'BCC copy, Excel export & bulk send' },
];

export const LEVEL_OPTIONS: Array<{ value: AccessLevel; label: string }> = [
  { value: 'NONE', label: 'No Access' },
  { value: 'VIEW', label: 'View Only' },
  { value: 'EDIT', label: 'View & Edit' },
  { value: 'FULL', label: 'Full Access' },
];

export function getUserPermissions(user: Partial<CrmUser> | null | undefined): UserPermissions {
  if (!user) return { ...DEFAULT_PERMISSIONS };
  if (user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN') {
    return { ...DEFAULT_PERMISSIONS };
  }
  const p = user.permissions;
  return {
    companies: p?.companies || 'FULL',
    people: p?.people || 'FULL',
    opportunities: p?.opportunities || 'FULL',
    campaigns: p?.campaigns || 'FULL',
  };
}

export function canAccess(
  user: Partial<CrmUser> | null | undefined,
  module: CrmModuleKey,
  minLevel: AccessLevel = 'VIEW',
): boolean {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN') return true;
  const perms = getUserPermissions(user);
  return RANK[perms[module]] >= RANK[minLevel];
}

export function summarizePermissions(user: Partial<CrmUser> | null | undefined): {
  label: string;
  tone: 'neutral' | 'warning' | 'info' | 'brand';
} {
  if (!user || user.role === 'SUPER_ADMIN' || user.role === 'DIVISION_ADMIN') {
    return { label: 'Full Access', tone: 'neutral' };
  }
  const perms = getUserPermissions(user);
  const vals = Object.values(perms);
  if (vals.every((v) => v === 'FULL')) return { label: 'Full Access', tone: 'neutral' };
  if (vals.every((v) => v === 'VIEW' || v === 'NONE')) return { label: 'Read-Only', tone: 'info' };
  return { label: 'Custom', tone: 'warning' };
}
