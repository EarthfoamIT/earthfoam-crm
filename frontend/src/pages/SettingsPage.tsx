import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ColumnDef } from '@tanstack/react-table';
import { Copy, Download, Edit3, Eye, LockOpen, Mail, Plus, RefreshCw, Shield, Trash2, Unplug, UserPlus, Users } from 'lucide-react';
import api from '@/lib/api';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { useAuth } from '@/context/AuthContext';
import {
  ACCESS_PRESETS,
  DEFAULT_PERMISSIONS,
  LEVEL_OPTIONS,
  MODULE_ROWS,
  getUserPermissions,
  summarizePermissions,
  type AccessLevel,
  type UserPermissions,
} from '@/lib/permissions';
import {
  Button,
  Card,
  DataTable,
  Modal,
  MultiSearchSelect,
  RichTextEditor,
  SearchSelect,
  StatusChip,
} from '@/components/ui';
import { formatDateTime } from '@/lib/date';

export const SettingsPage: React.FC = () => {
  const { user, division } = useAuth();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
  const canViewUsersTeams = isAdmin || user?.role === 'MANAGER';
  const [activeTab, setActiveTab] = useState<'users' | 'email' | 'erp' | 'security'>(() =>
    searchParams.get('gmail') ? 'email' : canViewUsersTeams ? 'users' : 'email',
  );

  // Security & Audit tab state
  const [policyForm, setPolicyForm] = useState<any>(null);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyMsg, setPolicyMsg] = useState('');
  const [auditCat, setAuditCat] = useState('');
  const [auditSeverity, setAuditSeverity] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPage, setAuditPage] = useState(0);

  useEffect(() => {
    if (!canViewUsersTeams && activeTab !== 'email') {
      setActiveTab('email');
    }
  }, [canViewUsersTeams, activeTab]);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [erpSyncing, setErpSyncing] = useState(false);
  const [erpSyncMsg, setErpSyncMsg] = useState('');

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSummary, setInviteSummary] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [accessUserId, setAccessUserId] = useState<number | null>(null);
  const [accessSearch, setAccessSearch] = useState('');
  const [editUser, setEditUser] = useState<any | null>(null);
  const [editUserTab, setEditUserTab] = useState<'profile' | 'access'>('profile');
  const [inviteTab, setInviteTab] = useState<'profile' | 'access'>('profile');
  const [editUserError, setEditUserError] = useState<string | null>(null);
  const [userActionBusy, setUserActionBusy] = useState<'resend' | 'reset' | null>(null);
  const [userActionMsg, setUserActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [teamModal, setTeamModal] = useState<any | null>(null);
  const [membersTeam, setMembersTeam] = useState<any | null>(null);
  const [addMemberUserId, setAddMemberUserId] = useState('');
  const [signature, setSignature] = useState(user?.signature_html || '');
  const [sigSaved, setSigSaved] = useState(false);
  const [imapOpen, setImapOpen] = useState(false);
  const [imapForm, setImapForm] = useState({
    email: user?.email || '',
    imap_host: 'mail.earthfoam.lk',
    imap_port: '993',
    password: '',
  });
  const [mailMsg, setMailMsg] = useState('');

  useEffect(() => {
    const gmailStatus = searchParams.get('gmail');
    if (!gmailStatus) return;
    if (gmailStatus === 'connected') {
      const email = searchParams.get('email') || '';
      setMailMsg(`Connected Gmail (${email})! Initial 90-day sync started.`);
      qc.invalidateQueries({ queryKey: ['my-mail-accounts'] });
      qc.invalidateQueries({ queryKey: ['companies'] });
    } else if (gmailStatus === 'error') {
      setMailMsg(`Gmail connection failed: ${searchParams.get('msg') || 'Unknown error'}`);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('gmail');
    next.delete('email');
    next.delete('msg');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, qc]);
  const [sigBuilder, setSigBuilder] = useState({
    signOff: 'Best regards,',
    name: user?.full_name || '',
    title: '',
    phone: '',
    website: 'www.earthfoam.com',
  });
  const [saving, setSaving] = useState(false);

  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [inviteForm, setInviteForm] = useState({
    email: '',
    full_name: '',
    role: 'REP',
    erp_company_id: '3',
    auth_provider: 'GOOGLE',
    password: '',
    managed_regions: [] as string[],
    managed_countries: [] as string[],
    team_ids: [] as string[],
    permissions: { ...DEFAULT_PERMISSIONS } as UserPermissions,
  });

  const { data: countries = [] } = useQuery({
    queryKey: ['countries'],
    queryFn: async () => (await api.get('/countries')).data,
  });

  const regionOptions = useMemo(
    () =>
      (Array.from(new Set(countries.map((c: any) => c.region).filter(Boolean))) as string[]).map(
        (r) => ({ value: r, label: r }),
      ),
    [countries],
  );

  const countryOptions = useMemo(
    () => countries.map((c: any) => ({ value: c.country, label: c.country, sublabel: c.region })),
    [countries],
  );

  const { data: users = [], isLoading: usersLoading } = useQuery({
    queryKey: ['crm-users'],
    enabled: canViewUsersTeams,
    queryFn: async () => (await api.get('/users')).data,
  });

  const { data: securityPolicy } = useQuery({
    queryKey: ['security-policy'],
    enabled: isAdmin && activeTab === 'security',
    queryFn: async () => (await api.get('/security/policy')).data,
  });

  useEffect(() => {
    if (securityPolicy) setPolicyForm(securityPolicy);
  }, [securityPolicy]);

  const { data: auditData, isLoading: auditLoading, refetch: refetchAudit } = useQuery({
    queryKey: ['security-audit-logs', auditCat, auditSeverity, auditSearch, auditPage],
    enabled: isAdmin && activeTab === 'security',
    queryFn: async () => {
      const p = new URLSearchParams({
        limit: '30',
        offset: String(auditPage * 30),
      });
      if (auditCat) p.set('category', auditCat);
      if (auditSeverity) p.set('severity', auditSeverity);
      if (auditSearch.trim()) p.set('search', auditSearch.trim());
      return (await api.get(`/security/audit-logs?${p.toString()}`)).data;
    },
  });

  const { data: teams = [] } = useQuery({
    queryKey: ['crm-teams'],
    enabled: canViewUsersTeams,
    queryFn: async () => (await api.get('/teams')).data,
  });

  const teamOptions = useMemo(
    () =>
      teams.map((t: any) => ({
        value: String(t.id),
        label: t.name,
        sublabel: `${t.erp_company_id === 7 ? 'Local' : 'Export'}${t.region ? ` · ${t.region}` : ''}`,
      })),
    [teams],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u: any) => {
      if (userRoleFilter && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return `${u.full_name || ''} ${u.email || ''} ${u.team_names || ''} ${u.managed_countries || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [users, userSearch, userRoleFilter]);

  const userColumns = useMemo<ColumnDef<any, any>[]>(
    () => [
      {
        id: 'full_name',
        accessorKey: 'full_name',
        header: 'User',
        cell: ({ row }) => {
          const isLocked =
            row.original.locked_until &&
            new Date(row.original.locked_until).getTime() > Date.now();
          return (
            <div>
              <div className="font-bold text-ink flex items-center gap-1.5 flex-wrap">
                <span>{row.original.full_name}</span>
                {!row.original.is_active ? <StatusChip label="Inactive" tone="danger" /> : null}
                {isLocked ? (
                  <>
                    <StatusChip label="Locked" tone="warning" />
                    {isAdmin ? (
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await api.post(`/users/${row.original.id}/unlock`);
                          qc.invalidateQueries({ queryKey: ['crm-users'] });
                        }}
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold text-brand-text hover:underline"
                        title="Unlock account"
                      >
                        <LockOpen className="w-3 h-3" />
                        Unlock
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
              <div className="text-[11px] text-muted">{row.original.email}</div>
            </div>
          );
        },
      },
      {
        id: 'role',
        accessorKey: 'role',
        header: 'Role',
        cell: ({ row }) => {
          const summary = summarizePermissions(row.original);
          return (
            <div className="flex items-center gap-1 flex-wrap">
              <StatusChip label={String(row.original.role || 'REP')} tone="brand" />
              {summary.label !== 'Full Access' ? (
                <StatusChip label={summary.label} tone={summary.tone} />
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'erp_company_id',
        accessorKey: 'erp_company_id',
        header: 'Division',
        cell: ({ getValue }) => {
          const v = getValue();
          return (
            <StatusChip
              label={v === null ? 'Both' : v === 7 ? 'Earthfoam (Retail)' : 'Earthfoam (Export)'}
              tone="neutral"
            />
          );
        },
      },
      {
        id: 'team_names',
        accessorKey: 'team_names',
        header: 'Teams',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'managed_countries',
        accessorKey: 'managed_countries',
        header: 'Managed Countries',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'actions',
        header: 'Access',
        enableColumnFilter: false,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAccessSearch('');
              setAccessUserId(Number(row.original.id));
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-bg text-brand-text text-[11px] font-semibold hover:opacity-90"
          >
            <Eye className="w-3 h-3" />
            View Access
          </button>
        ),
      },
    ],
    [],
  );

  const { data: accessibleData, isLoading: accessLoading } = useQuery({
    queryKey: ['user-accessible', accessUserId],
    enabled: Boolean(accessUserId),
    queryFn: async () => (await api.get(`/users/${accessUserId}/accessible-companies`)).data,
  });

  const { data: teamMembers = [] } = useQuery({
    queryKey: ['team-members', membersTeam?.id],
    enabled: Boolean(membersTeam?.id),
    queryFn: async () => (await api.get(`/teams/${membersTeam.id}/members`)).data,
  });

  const { data: erpStatus } = useQuery({
    queryKey: ['erp-bridge-status'],
    enabled: isAdmin,
    queryFn: async () => (await api.get('/erp-bridge/status')).data,
  });

  const { data: mailAccounts = [] } = useQuery({
    queryKey: ['my-mail-accounts'],
    queryFn: async () => (await api.get('/mail-accounts/me')).data,
  });

  const { data: teamMailHealth = [] } = useQuery({
    queryKey: ['team-mail-health'],
    enabled: canViewUsersTeams,
    queryFn: async () => (await api.get('/mail-accounts/team-status')).data,
  });

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { password: _unused, ...restInvite } = inviteForm;
      const res = await api.post('/users', {
        ...restInvite,
        managed_regions: inviteForm.managed_regions.join(','),
        managed_countries: inviteForm.managed_countries.join(','),
        team_ids: inviteForm.team_ids.map(Number),
        erp_company_id:
          inviteForm.role === 'SUPER_ADMIN' && inviteForm.erp_company_id === ''
            ? null
            : Number(inviteForm.erp_company_id),
      });
      const loginUrl = window.location.origin + '/login';
      const emailNote = res.data?.email_sent
        ? `Invite email sent to ${inviteForm.email} from Earthfoam CRM (noreply@earthfoam.lk).`
        : `User created, but email failed to send (${res.data?.email_error || 'check SMTP config'}). You can use Resend Invite once SMTP is ready.`;
      const howToLogin =
        inviteForm.auth_provider === 'GOOGLE'
          ? 'They can click "Sign in with Google" using their company email.'
          : 'A one-time temporary password was generated and emailed (they will be required to change it immediately on first login).';
      setInviteSummary(`${emailNote}\n\nLogin URL: ${loginUrl}\n${howToLogin}`);
      setInviteCopied(false);
      qc.invalidateQueries({ queryKey: ['crm-users'] });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setSaving(true);
    setEditUserError(null);
    try {
      const payload: any = {
        email: editUser.email,
        full_name: editUser.full_name,
        role: editUser.role,
        erp_company_id:
          editUser.role === 'SUPER_ADMIN' && editUser.erp_company_id === ''
            ? null
            : Number(editUser.erp_company_id),
        managed_regions: Array.isArray(editUser.managed_regions_arr)
          ? editUser.managed_regions_arr.join(',')
          : editUser.managed_regions,
        managed_countries: Array.isArray(editUser.managed_countries_arr)
          ? editUser.managed_countries_arr.join(',')
          : editUser.managed_countries,
        is_active: editUser.is_active,
        team_ids: (editUser.team_ids_arr || []).map(Number),
        permissions: editUser.permissions || { ...DEFAULT_PERMISSIONS },
      };
      await api.patch(`/users/${editUser.id}`, payload);
      setEditUser(null);
      qc.invalidateQueries({ queryKey: ['crm-users'] });
    } catch (err: any) {
      setEditUserError(err?.response?.data?.message || 'Failed to update user.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamModal) return;
    setSaving(true);
    try {
      if (teamModal.id) {
        await api.patch(`/teams/${teamModal.id}`, teamModal);
      } else {
        await api.post('/teams', teamModal);
      }
      setTeamModal(null);
      qc.invalidateQueries({ queryKey: ['crm-teams'] });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTeam = async (team: any) => {
    if (!window.confirm(`Soft-delete team "${team.name}"?`)) return;
    await api.delete(`/teams/${team.id}`);
    qc.invalidateQueries({ queryKey: ['crm-teams'] });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">Settings</h1>
          <p className="text-[11px] text-muted">
            {canViewUsersTeams
              ? 'Manage users, teams, email sync, signatures, and ERP customer sync'
              : 'Manage your connected mailbox and email signature'}
          </p>
        </div>
        {isAdmin && activeTab === 'users' ? (
          <div className="flex items-center gap-1.5">
            <Button
              variant="outlined"
              size="sm"
              onClick={() => setTeamModal({ name: '', erp_company_id: 3, region: '' })}
            >
              <Plus className="w-3.5 h-3.5" />
              New Team
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setInviteSummary(null);
                setInviteTab('profile');
                setInviteOpen(true);
              }}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Invite User
            </Button>
          </div>
        ) : null}
      </div>

      {/* Settings Tabs */}
      <div className="flex items-center gap-1.5 flex-wrap border-b border-border-subtle pb-2">
        {[
          { id: 'users', label: 'Users & Teams', show: canViewUsersTeams },
          { id: 'email', label: 'Email & Signature', show: true },
          { id: 'erp', label: 'ERP Sync', show: isAdmin },
          { id: 'security', label: 'Security & Audit', show: isAdmin },
        ]
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as 'users' | 'email' | 'erp' | 'security')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                activeTab === t.id
                  ? 'bg-brand-solid text-white'
                  : 'bg-white border border-border text-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {activeTab === 'security' && isAdmin ? (
        <div className="space-y-4">
          <Card
            title="Password, Lockout & Device Security Policy"
            subtitle="ISO 27001 A.5.17 / OWASP ASVS aligned controls. Only Super Admins can modify global policy."
            headerAction={
              user?.role === 'SUPER_ADMIN' && policyForm ? (
                <Button
                  variant="primary"
                  size="sm"
                  loading={policySaving}
                  onClick={async () => {
                    setPolicySaving(true);
                    setPolicyMsg('');
                    try {
                      const res = await api.put('/security/policy', policyForm);
                      setPolicyForm(res.data);
                      setPolicyMsg('Security policy saved.');
                      qc.invalidateQueries({ queryKey: ['security-policy'] });
                      qc.invalidateQueries({ queryKey: ['security-audit-logs'] });
                    } finally {
                      setPolicySaving(false);
                    }
                  }}
                >
                  Save Policy
                </Button>
              ) : null
            }
          >
            {policyForm ? (
              <div className="space-y-3 text-xs">
                {policyMsg ? (
                  <div className="p-2 rounded-lg bg-[#DCFCE7] text-[#166534] font-semibold">
                    {policyMsg}
                  </div>
                ) : null}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="font-bold text-ink block mb-1">Min Password Length</label>
                    <input
                      type="number"
                      min={8}
                      max={64}
                      disabled={user?.role !== 'SUPER_ADMIN'}
                      value={policyForm.min_length}
                      onChange={(e) =>
                        setPolicyForm({ ...policyForm, min_length: Number(e.target.value) })
                      }
                      className="w-full h-8 rounded-lg border border-border px-2.5 bg-white disabled:bg-surface-muted"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-ink block mb-1">
                      Password Rotation (days, 0 = off)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      disabled={user?.role !== 'SUPER_ADMIN'}
                      value={policyForm.password_rotation_days}
                      onChange={(e) =>
                        setPolicyForm({
                          ...policyForm,
                          password_rotation_days: Number(e.target.value),
                        })
                      }
                      className="w-full h-8 rounded-lg border border-border px-2.5 bg-white disabled:bg-surface-muted"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-ink block mb-1">
                      Disallow Last N Passwords
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      disabled={user?.role !== 'SUPER_ADMIN'}
                      value={policyForm.password_history_count}
                      onChange={(e) =>
                        setPolicyForm({
                          ...policyForm,
                          password_history_count: Number(e.target.value),
                        })
                      }
                      className="w-full h-8 rounded-lg border border-border px-2.5 bg-white disabled:bg-surface-muted"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-ink block mb-1">
                      Max Failed Logins / Lockout (min)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={3}
                        max={20}
                        disabled={user?.role !== 'SUPER_ADMIN'}
                        value={policyForm.max_failed_logins}
                        onChange={(e) =>
                          setPolicyForm({
                            ...policyForm,
                            max_failed_logins: Number(e.target.value),
                          })
                        }
                        className="w-1/2 h-8 rounded-lg border border-border px-2 bg-white disabled:bg-surface-muted"
                        title="Max failed attempts"
                      />
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        disabled={user?.role !== 'SUPER_ADMIN'}
                        value={policyForm.lockout_minutes}
                        onChange={(e) =>
                          setPolicyForm({
                            ...policyForm,
                            lockout_minutes: Number(e.target.value),
                          })
                        }
                        className="w-1/2 h-8 rounded-lg border border-border px-2 bg-white disabled:bg-surface-muted"
                        title="Lockout duration in minutes"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 flex-wrap pt-1">
                  {[
                    { key: 'require_uppercase', label: 'Require Uppercase (A-Z)' },
                    { key: 'require_lowercase', label: 'Require Lowercase (a-z)' },
                    { key: 'require_number', label: 'Require Numbers (0-9)' },
                    { key: 'require_symbol', label: 'Require Symbols (!@#$)' },
                    { key: 'alert_new_device', label: 'Alert on Unrecognized Device Logins' },
                  ].map((opt) => (
                    <label
                      key={opt.key}
                      className="inline-flex items-center gap-1.5 font-semibold text-body cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        disabled={user?.role !== 'SUPER_ADMIN'}
                        checked={Boolean(policyForm[opt.key])}
                        onChange={(e) =>
                          setPolicyForm({ ...policyForm, [opt.key]: e.target.checked })
                        }
                        className="rounded border-border"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>

          <Card
            title="Security & AI Audit Trail"
            subtitle="Append-only record of logins, failed attempts, new devices, role/permission changes, deletes, merges, and AI usage."
            headerAction={
              <div className="flex items-center gap-2">
                <Button variant="outlined" size="sm" onClick={() => refetchAudit()}>
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </Button>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={async () => {
                    const p = new URLSearchParams();
                    if (auditCat) p.set('category', auditCat);
                    if (auditSeverity) p.set('severity', auditSeverity);
                    if (auditSearch.trim()) p.set('search', auditSearch.trim());
                    const res = await api.get(`/security/audit-logs/export?${p.toString()}`, {
                      responseType: 'blob',
                    });
                    const url = window.URL.createObjectURL(new Blob([res.data]));
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `earthfoam-security-audit-${new Date().toISOString().slice(0, 10)}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    window.URL.revokeObjectURL(url);
                  }}
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV (Auditors)
                </Button>
              </div>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={auditCat}
                  onChange={(e) => {
                    setAuditCat(e.target.value);
                    setAuditPage(0);
                  }}
                  className="h-8 rounded-lg border border-border px-2.5 bg-white"
                >
                  <option value="">All Categories</option>
                  <option value="AUTH">Auth &amp; Devices</option>
                  <option value="ACCESS">Access, Roles &amp; Policy</option>
                  <option value="DATA">Customers, Contacts &amp; Privacy</option>
                  <option value="AI">AI Usage &amp; Blocked Prompts</option>
                </select>
                <select
                  value={auditSeverity}
                  onChange={(e) => {
                    setAuditSeverity(e.target.value);
                    setAuditPage(0);
                  }}
                  className="h-8 rounded-lg border border-border px-2.5 bg-white"
                >
                  <option value="">All Severities</option>
                  <option value="INFO">INFO</option>
                  <option value="WARNING">WARNING</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
                <input
                  value={auditSearch}
                  onChange={(e) => {
                    setAuditSearch(e.target.value);
                    setAuditPage(0);
                  }}
                  placeholder="Search actor email, event, IP, target..."
                  className="h-8 rounded-lg border border-border px-2.5 w-64 bg-white"
                />
              </div>

              <div className="overflow-x-auto border border-border-subtle rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-muted text-[11px] font-bold uppercase text-muted">
                    <tr>
                      <th className="py-2 px-2.5">Time</th>
                      <th className="py-2 px-2.5">Severity</th>
                      <th className="py-2 px-2.5">Event</th>
                      <th className="py-2 px-2.5">Actor</th>
                      <th className="py-2 px-2.5">Target</th>
                      <th className="py-2 px-2.5">IP</th>
                      <th className="py-2 px-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-[11px]">
                    {auditLoading ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-muted">
                          Loading audit logs...
                        </td>
                      </tr>
                    ) : !(auditData?.items || []).length ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-muted">
                          No audit events match this filter yet.
                        </td>
                      </tr>
                    ) : (
                      (auditData?.items || []).map((log: any) => (
                        <tr key={log.id} className="hover:bg-surface-subtle/60">
                          <td className="py-1.5 px-2.5 whitespace-nowrap text-muted">
                            {formatDateTime(log.created_at)}
                          </td>
                          <td className="py-1.5 px-2.5">
                            <StatusChip
                              label={log.severity}
                              tone={
                                log.severity === 'CRITICAL'
                                  ? 'danger'
                                  : log.severity === 'WARNING'
                                    ? 'warning'
                                    : 'neutral'
                              }
                            />
                          </td>
                          <td className="py-1.5 px-2.5 font-bold text-ink whitespace-nowrap">
                            {log.event_type}
                          </td>
                          <td className="py-1.5 px-2.5 text-body">{log.actor_email || '—'}</td>
                          <td className="py-1.5 px-2.5 text-body max-w-[200px] truncate">
                            {log.target_label ||
                              (log.target_type ? `${log.target_type} #${log.target_id}` : '—')}
                          </td>
                          <td className="py-1.5 px-2.5 text-muted whitespace-nowrap">
                            {log.ip_address || '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-muted max-w-[240px] truncate">
                            {log.details_json || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>Total events: {Number(auditData?.total || 0)}</span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outlined"
                    disabled={auditPage === 0}
                    onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
                  >
                    Prev
                  </Button>
                  <span>Page {auditPage + 1}</span>
                  <Button
                    size="sm"
                    variant="outlined"
                    disabled={(auditPage + 1) * 30 >= Number(auditData?.total || 0)}
                    onClick={() => setAuditPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {activeTab === 'erp' && isAdmin ? (
        <Card
          title="Earthfoam ERP Sync"
          subtitle="Keep Current and Sample customers in sync between Earthfoam ERP and CRM"
          headerAction={
            <Button
              variant="primary"
              size="sm"
              loading={erpSyncing}
              onClick={async () => {
                setErpSyncing(true);
                setErpSyncMsg('');
                try {
                  const res = await api.post('/companies/sync-erp', {
                    division: division || undefined,
                  });
                  setErpSyncMsg(
                    `ERP Sync complete: ${res.data.syncedNew} new, ${res.data.updatedExisting} updated, ${res.data.contactsAdded} contacts added.`,
                  );
                  qc.invalidateQueries({ queryKey: ['companies'] });
                  qc.invalidateQueries({ queryKey: ['contacts'] });
                  qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
                } catch (err: any) {
                  setErpSyncMsg(err?.response?.data?.message || 'ERP Sync failed.');
                } finally {
                  setErpSyncing(false);
                }
              }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync Existing ERP Customers
            </Button>
          }
        >
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-muted font-semibold">ERP Connection Status:</span>
              <StatusChip
                label={erpStatus?.apiKeyConfigured ? 'Connected' : 'Not Connected'}
                tone={erpStatus?.apiKeyConfigured ? 'success' : 'warning'}
              />
            </div>
            <p className="text-muted">
              Syncs Current and Sample customers from Earthfoam (Export) &amp; Earthfoam (Retail)
              into the CRM without duplicating existing companies or overwriting your CRM notes and
              email threads. Promoting a prospect in CRM also automatically updates Earthfoam ERP.
            </p>
            {erpSyncMsg ? (
              <div className="p-2.5 rounded-lg bg-[#DCFCE7] text-[#166534] font-semibold">
                {erpSyncMsg}
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {activeTab === 'users' && canViewUsersTeams ? (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2">
          <DataTable
            screenKey="settings-users"
            data={filteredUsers}
            columns={userColumns}
            loading={usersLoading}
            onRowClick={
              isAdmin
                ? (u) => {
                    setEditUserTab('profile');
                    setEditUserError(null);
                    setUserActionMsg(null);
                    setEditUser({
                      ...u,
                      erp_company_id: u.erp_company_id === null ? '' : String(u.erp_company_id),
                      team_ids_arr: u.team_ids ? String(u.team_ids).split(',').filter(Boolean) : [],
                      managed_regions_arr: u.managed_regions
                        ? String(u.managed_regions).split(',').map((s: string) => s.trim()).filter(Boolean)
                        : [],
                      managed_countries_arr: u.managed_countries
                        ? String(u.managed_countries).split(',').map((s: string) => s.trim()).filter(Boolean)
                        : [],
                      permissions: getUserPermissions(u),
                    });
                  }
                : undefined
            }
            toolbarExtra={
              <>
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search users, email, teams..."
                  className="h-7 rounded-full border border-border px-3 text-xs bg-surface-subtle focus:outline-none focus:border-brand w-48"
                />
                <SearchSelect
                  size="sm"
                  value={userRoleFilter}
                  onChange={setUserRoleFilter}
                  options={[
                    { value: 'SUPER_ADMIN', label: 'Super Admin' },
                    { value: 'DIVISION_ADMIN', label: 'Division Admin' },
                    { value: 'MANAGER', label: 'Manager' },
                    { value: 'REP', label: 'Sales Rep' },
                  ]}
                  placeholder="All Roles"
                  className="w-36"
                />
              </>
            }
          />
        </div>

        <Card title="Teams">
          <div className="space-y-2 text-xs">
            {teams.map((t: any) => (
              <div
                key={t.id}
                className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-ink truncate">{t.name}</div>
                  <div className="text-muted">
                    {t.erp_company_id === 7 ? 'Earthfoam (Retail)' : 'Earthfoam (Export)'} · {t.region || '—'} ·{' '}
                    {t.member_count} members
                  </div>
                </div>
                {isAdmin ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => setMembersTeam(t)}
                      className="p-1 rounded hover:bg-white text-muted hover:text-ink"
                      title="Manage members"
                    >
                      <Users className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setTeamModal({ ...t })}
                      className="p-1 rounded hover:bg-white text-muted hover:text-ink"
                      title="Edit team"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteTeam(t)}
                      className="p-1 rounded hover:bg-[#FDE8E7] text-muted hover:text-[#B42318]"
                      title="Soft delete team"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </Card>
      </div>
      ) : null}

      {activeTab === 'email' ? (
      <div className="space-y-3">
      {/* Connected Mailboxes (Gmail & IceWarp IMAP) */}
      <Card
        title="Connected Mailboxes (Email Sync)"
        subtitle="Connect Google Workspace (@earthfoam.com) or IceWarp IMAP (@earthfoam.lk)"
        headerAction={
          <div className="flex items-center gap-1.5">
            <Button
              variant="outlined"
              size="sm"
              onClick={async () => {
                setMailMsg('');
                const res = await api.get('/mail-accounts/gmail/connect');
                if (res.data?.configured && res.data?.url) {
                  window.location.href = res.data.url;
                } else {
                  setMailMsg(res.data?.message || 'Google OAuth not configured yet.');
                }
              }}
            >
              <Mail className="w-3.5 h-3.5" />
              Connect Gmail
            </Button>
            <Button variant="tonal" size="sm" onClick={() => setImapOpen(true)}>
              <Mail className="w-3.5 h-3.5" />
              Connect IceWarp IMAP
            </Button>
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          {mailMsg ? (
            <div className="p-2.5 rounded-lg bg-[#FEF3C7] text-[#92400E] font-semibold">
              {mailMsg}
            </div>
          ) : null}
          {mailAccounts.length === 0 ? (
            <div className="text-muted py-2">No mailbox connected for your account yet.</div>
          ) : (
            mailAccounts.map((acc: any) => (
              <div
                key={acc.id}
                className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle flex items-center justify-between gap-2 flex-wrap"
              >
                <div>
                  <div className="font-bold text-ink">
                    {acc.email} <StatusChip label={acc.provider} tone="brand" className="ml-1" />
                  </div>
                  <div className="text-muted">
                    Last synced: {formatDateTime(acc.last_synced_at, 'Never')}
                    {acc.imap_host ? ` · ${acc.imap_host}:${acc.imap_port}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outlined"
                    size="sm"
                    loading={syncingId === acc.id}
                    onClick={async () => {
                      setMailMsg('');
                      setSyncingId(acc.id);
                      try {
                        const res = await api.post(`/mail-accounts/${acc.id}/sync-now`);
                        setMailMsg(
                          `Sync finished: checked=${res.data.checked}, inserted=${res.data.inserted}`,
                        );
                        qc.invalidateQueries({ queryKey: ['my-mail-accounts'] });
                        qc.invalidateQueries({ queryKey: ['companies'] });
                      } catch (err: any) {
                        setMailMsg(err?.response?.data?.message || 'Sync failed.');
                      } finally {
                        setSyncingId(null);
                      }
                    }}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Sync Now
                  </Button>
                  <Button
                    variant="outlined"
                    size="sm"
                    onClick={async () => {
                      await api.delete(`/mail-accounts/${acc.id}`);
                      qc.invalidateQueries({ queryKey: ['my-mail-accounts'] });
                    }}
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    Disconnect
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {canViewUsersTeams ? (
        <Card
          title="Team Mailbox Sync Health"
          subtitle="Monitor connected Gmail & IceWarp mailboxes across your team"
        >
          <div className="divide-y divide-border-subtle text-xs">
            {teamMailHealth.length === 0 ? (
              <div className="py-4 text-center text-muted">
                No active team mailboxes connected yet.
              </div>
            ) : (
              teamMailHealth.map((m: any) => {
                const hasCreds = Boolean(m.has_credentials);
                const lastMs = m.last_synced_at ? new Date(m.last_synced_at).getTime() : 0;
                const staleHours = lastMs ? (Date.now() - lastMs) / 3600000 : 999;
                const isStale = !lastMs || staleHours > 24;
                return (
                  <div
                    key={`tmh-${m.id}`}
                    className="py-2 flex items-center justify-between gap-2 flex-wrap"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-ink truncate">
                        {m.full_name}{' '}
                        <span className="font-normal text-muted">({m.mailbox_email})</span>
                      </div>
                      <div className="text-[11px] text-muted">
                        {m.provider} · {Number(m.synced_count || 0).toLocaleString()} synced · Last:{' '}
                        {m.last_synced_at ? formatDateTime(m.last_synced_at) : 'Never'}
                      </div>
                    </div>
                    <StatusChip
                      label={!hasCreds ? 'Awaiting Login' : isStale ? 'Stale (>24h)' : 'Healthy'}
                      tone={!hasCreds ? 'neutral' : isStale ? 'warning' : 'success'}
                    />
                  </div>
                );
              })
            )}
          </div>
        </Card>
      ) : null}

      {/* Personal Email Signature */}
      <Card
        title="My Email Signature"
        subtitle="Fill in your details or format visually — no HTML knowledge needed"
      >
        <div className="space-y-3 text-xs">
          {/* 1-Click Signature Builder */}
          <div className="p-3 rounded-xl bg-surface-muted border border-border-subtle">
            <div className="font-bold text-ink mb-2">Quick Signature Generator</div>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input
                value={sigBuilder.signOff}
                onChange={(e) => setSigBuilder({ ...sigBuilder, signOff: e.target.value })}
                placeholder="Sign-off (e.g. Best regards,)"
                className="h-8 rounded-lg border border-border px-2.5 bg-white"
              />
              <input
                value={sigBuilder.name}
                onChange={(e) => setSigBuilder({ ...sigBuilder, name: e.target.value })}
                placeholder="Your Full Name"
                className="h-8 rounded-lg border border-border px-2.5 bg-white"
              />
              <input
                value={sigBuilder.title}
                onChange={(e) => setSigBuilder({ ...sigBuilder, title: e.target.value })}
                placeholder="Job Title (e.g. Sales Manager)"
                className="h-8 rounded-lg border border-border px-2.5 bg-white"
              />
              <input
                value={sigBuilder.phone}
                onChange={(e) => setSigBuilder({ ...sigBuilder, phone: e.target.value })}
                placeholder="Phone / WhatsApp"
                className="h-8 rounded-lg border border-border px-2.5 bg-white"
              />
              <Button
                type="button"
                variant="tonal"
                size="sm"
                onClick={() => {
                  const lines = [
                    sigBuilder.signOff ? `<p>${sigBuilder.signOff}</p>` : '',
                    `<p><strong>${sigBuilder.name || user?.full_name || ''}</strong>${
                      sigBuilder.title ? `<br/>${sigBuilder.title}` : ''
                    }<br/><span style="color:#9A3D1C;"><strong>Earthfoam</strong></span>${
                      sigBuilder.phone ? ` · ${sigBuilder.phone}` : ''
                    }${sigBuilder.website ? ` · ${sigBuilder.website}` : ''}</p>`,
                  ]
                    .filter(Boolean)
                    .join('');
                  setSignature(lines);
                  setSigSaved(false);
                }}
              >
                Generate Signature
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-2">
              <RichTextEditor
                value={signature}
                onChange={(html) => {
                  setSignature(html);
                  setSigSaved(false);
                }}
                minHeight={120}
                placeholder="Type and format your email signature visually..."
              />
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    await api.put('/auth/me/signature', { signature_html: signature });
                    setSigSaved(true);
                  }}
                >
                  Save Signature
                </Button>
                {sigSaved ? <StatusChip label="Saved" tone="success" /> : null}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle">
              <div className="text-muted font-semibold mb-1.5">Live Email Preview:</div>
              <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(signature) || '<em>No signature set</em>' }} />
            </div>
          </div>
        </div>
      </Card>
      </div>
      ) : null}

      {/* Connect IceWarp IMAP Modal */}
      <Modal
        open={imapOpen}
        onClose={() => setImapOpen(false)}
        title="Connect IceWarp IMAP Mailbox (@earthfoam.lk)"
        subtitle="Enter your @earthfoam.lk mailbox details to sync customer emails."
        maxWidth="sm"
        footer={
          <>
            <Button variant="outlined" onClick={() => setImapOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="imap-form" variant="primary" loading={saving}>
              Save &amp; Connect
            </Button>
          </>
        }
      >
        <form
          id="imap-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              await api.post('/mail-accounts/imap', {
                ...imapForm,
                imap_port: Number(imapForm.imap_port || 993),
              });
              setImapOpen(false);
              setMailMsg('IceWarp IMAP mailbox connected.');
              qc.invalidateQueries({ queryKey: ['my-mail-accounts'] });
            } finally {
              setSaving(false);
            }
          }}
          className="space-y-2.5 text-xs"
        >
          <div>
            <label className="font-bold text-ink block mb-1">Email *</label>
            <input
              type="email"
              required
              value={imapForm.email}
              onChange={(e) => setImapForm({ ...imapForm, email: e.target.value })}
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="font-bold text-ink block mb-1">IMAP Host *</label>
              <input
                required
                value={imapForm.imap_host}
                onChange={(e) => setImapForm({ ...imapForm, imap_host: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Port</label>
              <input
                type="number"
                value={imapForm.imap_port}
                onChange={(e) => setImapForm({ ...imapForm, imap_port: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Mailbox Password *</label>
            <input
              type="password"
              required
              value={imapForm.password}
              onChange={(e) => setImapForm({ ...imapForm, password: e.target.value })}
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
        </form>
      </Modal>

      {/* Team Create / Edit Modal */}
      <Modal
        open={Boolean(teamModal)}
        onClose={() => setTeamModal(null)}
        title={teamModal?.id ? 'Edit Team' : 'Create Team'}
        footer={
          <>
            <Button variant="outlined" onClick={() => setTeamModal(null)}>
              Cancel
            </Button>
            <Button type="submit" form="team-form" variant="primary" loading={saving}>
              Save Team
            </Button>
          </>
        }
      >
        {teamModal ? (
          <form id="team-form" onSubmit={handleSaveTeam} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-ink block mb-1">Team Name *</label>
              <input
                required
                value={teamModal.name || ''}
                onChange={(e) => setTeamModal({ ...teamModal, name: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-ink block mb-1">Division</label>
                <select
                  value={teamModal.erp_company_id ?? 3}
                  onChange={(e) =>
                    setTeamModal({ ...teamModal, erp_company_id: Number(e.target.value) })
                  }
                  className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                >
                  <option value={3}>Earthfoam (Export)</option>
                  <option value={7}>Earthfoam (Retail)</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Region</label>
                <input
                  value={teamModal.region || ''}
                  onChange={(e) => setTeamModal({ ...teamModal, region: e.target.value })}
                  placeholder="e.g. Northern America"
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Team Members Modal */}
      <Modal
        open={Boolean(membersTeam)}
        onClose={() => setMembersTeam(null)}
        title={`Team Members — ${membersTeam?.name || ''}`}
      >
        <div className="space-y-3 text-xs">
          <div className="flex gap-2">
            <SearchSelect
              value={addMemberUserId}
              onChange={setAddMemberUserId}
              options={users.map((u: any) => ({
                value: String(u.id),
                label: u.full_name,
                sublabel: u.email,
              }))}
              placeholder="Select user to add..."
              className="flex-1"
            />
            <Button
              variant="primary"
              size="sm"
              disabled={!addMemberUserId}
              onClick={async () => {
                await api.post(`/teams/${membersTeam.id}/members`, {
                  user_id: Number(addMemberUserId),
                });
                setAddMemberUserId('');
                qc.invalidateQueries({ queryKey: ['team-members', membersTeam.id] });
                qc.invalidateQueries({ queryKey: ['crm-teams'] });
              }}
            >
              Add
            </Button>
          </div>
          <div className="divide-y divide-border-subtle">
            {teamMembers.map((m: any) => (
              <div key={m.id} className="py-2 flex items-center justify-between">
                <div>
                  <div className="font-bold text-ink">{m.full_name}</div>
                  <div className="text-muted">{m.email}</div>
                </div>
                <Button
                  variant="outlined"
                  size="sm"
                  onClick={async () => {
                    await api.delete(`/teams/${membersTeam.id}/members/${m.id}`);
                    qc.invalidateQueries({ queryKey: ['team-members', membersTeam.id] });
                    qc.invalidateQueries({ queryKey: ['crm-teams'] });
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editUser)}
        onClose={() => {
          setEditUser(null);
          setEditUserError(null);
          setEditUserTab('profile');
        }}
        title={`Edit User — ${editUser?.full_name || ''}`}
        footer={
          <>
            <Button
              variant="outlined"
              onClick={() => {
                setEditUser(null);
                setEditUserError(null);
                setEditUserTab('profile');
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="edit-user-form" variant="primary" loading={saving}>
              Save User
            </Button>
          </>
        }
      >
        {editUser ? (
          <form id="edit-user-form" onSubmit={handleSaveUser} className="space-y-3 text-xs">
            {editUserError ? (
              <div className="p-2.5 rounded-lg bg-[#FEE2E2] text-[#991B1B] font-semibold">
                {editUserError}
              </div>
            ) : null}

            {/* Modal Tabs */}
            <div className="flex items-center gap-1 border-b border-border-subtle pb-2">
              <button
                type="button"
                onClick={() => setEditUserTab('profile')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  editUserTab === 'profile'
                    ? 'bg-brand-soft text-brand-text'
                    : 'text-muted hover:text-ink hover:bg-surface-subtle'
                }`}
              >
                Profile &amp; Teams
              </button>
              <button
                type="button"
                onClick={() => setEditUserTab('access')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  editUserTab === 'access'
                    ? 'bg-brand-soft text-brand-text'
                    : 'text-muted hover:text-ink hover:bg-surface-subtle'
                }`}
              >
                <span>Access &amp; Permissions</span>
                {(() => {
                  const s = summarizePermissions(editUser);
                  return s.label !== 'Full Access' ? (
                    <StatusChip label={s.label} tone={s.tone} />
                  ) : null;
                })()}
              </button>
            </div>

            <div className={editUserTab === 'profile' ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : 'hidden'}>
              <div>
                <label className="font-bold text-ink block mb-1">Full Name</label>
                <input
                  required
                  value={editUser.full_name || ''}
                  onChange={(e) => setEditUser({ ...editUser, full_name: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Email Address</label>
                <input
                  required
                  type="email"
                  value={editUser.email || ''}
                  onChange={(e) => setEditUser({ ...editUser, email: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div className="sm:col-span-2 p-2.5 rounded-lg bg-surface-subtle border border-border-subtle space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="font-bold text-ink">Onboarding &amp; Password Actions</div>
                    <div className="text-[11px] text-muted">
                      Sent from Earthfoam CRM (noreply@earthfoam.lk). Temp passwords require
                      immediate change on login.
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      loading={userActionBusy === 'resend'}
                      disabled={userActionBusy !== null}
                      onClick={async () => {
                        setUserActionBusy('resend');
                        setUserActionMsg(null);
                        try {
                          const r = await api.post(`/users/${editUser.id}/resend-invite`);
                          setUserActionMsg({
                            ok: true,
                            text: r.data?.temp_password_regenerated
                              ? `Invite resent to ${editUser.email} with a fresh temporary password.`
                              : `Welcome email resent to ${editUser.email}.`,
                          });
                        } catch (err: any) {
                          setUserActionMsg({
                            ok: false,
                            text: err?.response?.data?.message || 'Failed to resend invite email.',
                          });
                        } finally {
                          setUserActionBusy(null);
                        }
                      }}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Resend Invite Email
                    </Button>
                    {editUser.auth_provider !== 'GOOGLE' ? (
                      <Button
                        type="button"
                        variant="tonal"
                        size="sm"
                        loading={userActionBusy === 'reset'}
                        disabled={userActionBusy !== null}
                        onClick={async () => {
                          setUserActionBusy('reset');
                          setUserActionMsg(null);
                          try {
                            await api.post(`/users/${editUser.id}/reset-password`);
                            setUserActionMsg({
                              ok: true,
                              text: `Temporary password generated and emailed to ${editUser.email}. User must change it on next login.`,
                            });
                            qc.invalidateQueries({ queryKey: ['crm-users'] });
                          } catch (err: any) {
                            setUserActionMsg({
                              ok: false,
                              text: err?.response?.data?.message || 'Failed to reset password.',
                            });
                          } finally {
                            setUserActionBusy(null);
                          }
                        }}
                      >
                        Reset &amp; Email Temp Password
                      </Button>
                    ) : null}
                  </div>
                </div>
                {userActionMsg ? (
                  <div
                    className={`p-2 rounded-lg text-[11px] font-semibold ${
                      userActionMsg.ok
                        ? 'bg-[#DCFCE7] text-[#166534]'
                        : 'bg-[#FDE8E7] text-[#B42318]'
                    }`}
                  >
                    {userActionMsg.text}
                  </div>
                ) : null}
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Role</label>
                <select
                  value={editUser.role}
                  onChange={(e) => setEditUser({ ...editUser, role: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                >
                  <option value="REP">Sales Rep</option>
                  <option value="MANAGER">Regional / Team Manager</option>
                  <option value="DIVISION_ADMIN">Division Admin</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Division</label>
                <select
                  value={editUser.erp_company_id ?? '3'}
                  onChange={(e) => setEditUser({ ...editUser, erp_company_id: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                >
                  <option value="3">Earthfoam (Export)</option>
                  <option value="7">Earthfoam (Retail)</option>
                  <option value="">Both (Super Admin)</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={Boolean(editUser.is_active)}
                    onChange={(e) => setEditUser({ ...editUser, is_active: e.target.checked })}
                  />
                  Active Account
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-ink block mb-1">Teams (multi-select)</label>
                <MultiSearchSelect
                  values={editUser.team_ids_arr || []}
                  onChange={(vals) => setEditUser({ ...editUser, team_ids_arr: vals })}
                  options={teamOptions}
                  placeholder="Assign one or more teams..."
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-ink block mb-1">
                  Managed Regions (multi-select)
                </label>
                <MultiSearchSelect
                  values={editUser.managed_regions_arr || []}
                  onChange={(vals) => setEditUser({ ...editUser, managed_regions_arr: vals })}
                  options={regionOptions}
                  placeholder="Select managed regions..."
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-ink block mb-1">
                  Managed Countries (multi-select)
                </label>
                <MultiSearchSelect
                  values={editUser.managed_countries_arr || []}
                  onChange={(vals) => setEditUser({ ...editUser, managed_countries_arr: vals })}
                  options={countryOptions}
                  placeholder="Select managed countries..."
                />
              </div>
            </div>

            {/* Access & Permissions Tab */}
            <div className={editUserTab === 'access' ? 'space-y-3' : 'hidden'}>
              {editUser.role === 'SUPER_ADMIN' || editUser.role === 'DIVISION_ADMIN' ? (
                <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle text-xs text-muted">
                  <div className="font-bold text-ink mb-0.5">Administrator Access</div>
                  {editUser.role === 'SUPER_ADMIN' ? 'Super Admins' : 'Division Admins'} always have
                  Full Access across Companies, People, Opportunities, and Campaigns.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold text-muted">Quick Presets:</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {ACCESS_PRESETS.map((preset) => {
                        const perms = editUser.permissions || DEFAULT_PERMISSIONS;
                        const isMatch = MODULE_ROWS.every(
                          (m) => perms[m.key] === preset.permissions[m.key],
                        );
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setEditUser({
                                ...editUser,
                                permissions: { ...preset.permissions },
                              })
                            }
                            className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                              isMatch
                                ? 'bg-brand-solid text-white border-brand-solid'
                                : 'bg-white border-border text-body hover:bg-surface-subtle'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="divide-y divide-border-subtle border border-border-subtle rounded-xl bg-white overflow-hidden">
                    {MODULE_ROWS.map((mod) => {
                      const perms = editUser.permissions || DEFAULT_PERMISSIONS;
                      const currentVal = perms[mod.key] || 'FULL';
                      return (
                        <div
                          key={mod.key}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-ink">{mod.label}</div>
                            <div className="text-[11px] text-muted">{mod.hint}</div>
                          </div>
                          <div className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 shrink-0">
                            {LEVEL_OPTIONS.map((opt) => {
                              const active = currentVal === opt.value;
                              const shortLabel =
                                opt.value === 'NONE'
                                  ? 'None'
                                  : opt.value === 'VIEW'
                                    ? 'View'
                                    : opt.value === 'EDIT'
                                      ? 'Edit'
                                      : 'Full';
                              const activeCls =
                                opt.value === 'NONE'
                                  ? 'bg-[#FDE8E7] text-[#B42318] shadow-sm'
                                  : opt.value === 'VIEW'
                                    ? 'bg-[#E0F2FE] text-[#075985] shadow-sm'
                                    : 'bg-brand-solid text-white shadow-sm';
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() =>
                                    setEditUser({
                                      ...editUser,
                                      permissions: {
                                        ...perms,
                                        [mod.key]: opt.value as AccessLevel,
                                      },
                                    })
                                  }
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                                    active ? activeCls : 'text-muted hover:text-ink'
                                  }`}
                                >
                                  {shortLabel}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Accessible Customers Modal */}
      <Modal
        open={Boolean(accessUserId)}
        onClose={() => setAccessUserId(null)}
        title={`Accessible Customers — ${accessibleData?.user?.full_name || 'Loading...'}`}
        subtitle={
          accessibleData?.user
            ? `${accessibleData.user.role} · ${accessibleData.total_accessible} accessible account(s)`
            : undefined
        }
        maxWidth="lg"
        footer={
          <Button variant="outlined" onClick={() => setAccessUserId(null)}>
            Close
          </Button>
        }
      >
        {accessLoading ? (
          <div className="py-8 text-center text-xs text-muted">Calculating access...</div>
        ) : accessibleData ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-xl bg-surface-subtle border border-border-subtle">
              <div>
                <div className="font-bold text-muted uppercase text-[10px]">Teams</div>
                <div className="font-semibold text-ink mt-0.5">
                  {accessibleData.user.teams?.map((t: any) => t.name).join(', ') || 'None'}
                </div>
              </div>
              <div>
                <div className="font-bold text-muted uppercase text-[10px]">Managed Regions</div>
                <div className="font-semibold text-ink mt-0.5">
                  {accessibleData.user.managed_regions?.join(', ') || 'None'}
                </div>
              </div>
              <div>
                <div className="font-bold text-muted uppercase text-[10px]">Managed Countries</div>
                <div className="font-semibold text-ink mt-0.5">
                  {accessibleData.user.managed_countries?.join(', ') || 'None'}
                </div>
              </div>
            </div>

            <input
              value={accessSearch}
              onChange={(e) => setAccessSearch(e.target.value)}
              placeholder="Filter accessible companies by name, country, or reason..."
              className="w-full h-8 rounded-full border border-border px-3 text-xs"
            />

            <div className="max-h-72 overflow-y-auto divide-y divide-border-subtle border border-border-subtle rounded-xl">
              {(accessibleData.companies || [])
                .filter((c: any) => {
                  const q = accessSearch.trim().toLowerCase();
                  if (!q) return true;
                  return `${c.name} ${c.country || ''} ${c.access_reasons.join(' ')}`
                    .toLowerCase()
                    .includes(q);
                })
                .slice(0, 200)
                .map((c: any) => (
                  <div key={c.id} className="p-2.5 flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <div className="font-bold text-ink">{c.name}</div>
                      <div className="text-[11px] text-muted">
                        {[c.country, c.region, c.customer_type].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {c.access_reasons.map((reason: string) => (
                        <StatusChip key={reason} label={reason} tone="brand" />
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Invite User Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setInviteSummary(null);
        }}
        title="Invite CRM User"
        subtitle="Add a user so they can sign in with Google (@earthfoam.com) or Email & Password (@earthfoam.lk)."
        footer={
          inviteSummary ? (
            <Button
              variant="primary"
              onClick={() => {
                setInviteOpen(false);
                setInviteSummary(null);
              }}
            >
              Done
            </Button>
          ) : (
            <>
              <Button variant="outlined" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="invite-user-form" variant="primary" loading={saving}>
                Create User
              </Button>
            </>
          )
        }
      >
        {inviteSummary ? (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-[#DCFCE7] text-[#166534] font-semibold">
              User created! Copy and send these login instructions to them:
            </div>
            <pre className="p-3 rounded-xl bg-surface-subtle border border-border-subtle whitespace-pre-wrap font-sans text-xs text-ink">
              {inviteSummary}
            </pre>
            <Button
              type="button"
              variant="tonal"
              size="sm"
              onClick={() => {
                navigator.clipboard.writeText(inviteSummary);
                setInviteCopied(true);
              }}
            >
              <Copy className="w-3.5 h-3.5" />
              {inviteCopied ? 'Copied!' : 'Copy Invite Message'}
            </Button>
          </div>
        ) : (
        <form id="invite-user-form" onSubmit={handleInvite} className="space-y-3 text-xs">
          <div className="flex items-center gap-1 border-b border-border-subtle pb-2">
            <button
              type="button"
              onClick={() => setInviteTab('profile')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                inviteTab === 'profile'
                  ? 'bg-brand-soft text-brand-text'
                  : 'text-muted hover:text-ink hover:bg-surface-subtle'
              }`}
            >
              Profile &amp; Teams
            </button>
            <button
              type="button"
              onClick={() => setInviteTab('access')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                inviteTab === 'access'
                  ? 'bg-brand-soft text-brand-text'
                  : 'text-muted hover:text-ink hover:bg-surface-subtle'
              }`}
            >
              Access &amp; Permissions
            </button>
          </div>
          <div className={inviteTab === 'profile' ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : 'hidden'}>
            <div>
              <label className="font-bold text-ink block mb-1">Full Name *</label>
              <input
                required
                value={inviteForm.full_name}
                onChange={(e) => setInviteForm({ ...inviteForm, full_name: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Email *</label>
              <input
                type="email"
                required
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
                placeholder="name@earthfoam.com or .lk"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Division</label>
              <select
                value={inviteForm.erp_company_id}
                onChange={(e) => setInviteForm({ ...inviteForm, erp_company_id: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2 bg-white"
              >
                <option value="3">Earthfoam (Export)</option>
                <option value="7">Earthfoam (Retail)</option>
                <option value="">Both Divisions (Super Admin)</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Role</label>
              <select
                value={inviteForm.role}
                onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2 bg-white"
              >
                <option value="REP">Sales Rep</option>
                <option value="MANAGER">Regional / Team Manager</option>
                <option value="DIVISION_ADMIN">Division Admin</option>
                <option value="SUPER_ADMIN">Super Admin</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Login Method</label>
              <select
                value={inviteForm.auth_provider}
                onChange={(e) => setInviteForm({ ...inviteForm, auth_provider: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2 bg-white"
              >
                <option value="GOOGLE">Google Workspace (@earthfoam.com)</option>
                <option value="PASSWORD">Email + Password (@earthfoam.lk)</option>
                <option value="BOTH">Both</option>
              </select>
            </div>
            <div className="flex items-center">
              <div className="text-[11px] text-muted bg-surface-subtle border border-border-subtle rounded-lg px-2.5 py-2 w-full">
                {inviteForm.auth_provider === 'GOOGLE'
                  ? 'A welcome email with a Google Sign-In link will be sent from Earthfoam CRM.'
                  : 'A policy-compliant temporary password will be auto-generated and emailed from Earthfoam CRM (user must change it on first login).'}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="font-bold text-ink block mb-1">Teams (multi-select)</label>
              <MultiSearchSelect
                values={inviteForm.team_ids}
                onChange={(vals) => setInviteForm({ ...inviteForm, team_ids: vals })}
                options={teamOptions}
                placeholder="Assign one or more teams..."
              />
            </div>
            <div className="sm:col-span-2">
              <label className="font-bold text-ink block mb-1">
                Managed Regions (multi-select)
              </label>
              <MultiSearchSelect
                values={inviteForm.managed_regions}
                onChange={(vals) => setInviteForm({ ...inviteForm, managed_regions: vals })}
                options={regionOptions}
                placeholder="Select managed regions..."
              />
            </div>
            <div className="sm:col-span-2">
              <label className="font-bold text-ink block mb-1">
                Managed Countries (multi-select)
              </label>
              <MultiSearchSelect
                values={inviteForm.managed_countries}
                onChange={(vals) => setInviteForm({ ...inviteForm, managed_countries: vals })}
                options={countryOptions}
                placeholder="Select managed countries..."
              />
            </div>
          </div>

          <div className={inviteTab === 'access' ? 'space-y-3' : 'hidden'}>
            {inviteForm.role === 'SUPER_ADMIN' || inviteForm.role === 'DIVISION_ADMIN' ? (
              <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle text-xs text-muted">
                <div className="font-bold text-ink mb-0.5">Administrator Access</div>
                Admins always have Full Access across Companies, People, Opportunities, and Campaigns.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-semibold text-muted">Quick Presets:</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {ACCESS_PRESETS.map((preset) => {
                      const isMatch = MODULE_ROWS.every(
                        (m) => inviteForm.permissions[m.key] === preset.permissions[m.key],
                      );
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            setInviteForm({
                              ...inviteForm,
                              permissions: { ...preset.permissions },
                            })
                          }
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                            isMatch
                              ? 'bg-brand-solid text-white border-brand-solid'
                              : 'bg-white border-border text-body hover:bg-surface-subtle'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="divide-y divide-border-subtle border border-border-subtle rounded-xl bg-white overflow-hidden">
                  {MODULE_ROWS.map((mod) => {
                    const currentVal = inviteForm.permissions[mod.key];
                    return (
                      <div
                        key={mod.key}
                        className="px-3 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-ink">{mod.label}</div>
                          <div className="text-[11px] text-muted">{mod.hint}</div>
                        </div>
                        <div className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 shrink-0">
                          {LEVEL_OPTIONS.map((opt) => {
                            const active = currentVal === opt.value;
                            const shortLabel =
                              opt.value === 'NONE'
                                ? 'None'
                                : opt.value === 'VIEW'
                                  ? 'View'
                                  : opt.value === 'EDIT'
                                    ? 'Edit'
                                    : 'Full';
                            const activeCls =
                              opt.value === 'NONE'
                                ? 'bg-[#FDE8E7] text-[#B42318] shadow-sm'
                                : opt.value === 'VIEW'
                                  ? 'bg-[#E0F2FE] text-[#075985] shadow-sm'
                                  : 'bg-brand-solid text-white shadow-sm';
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setInviteForm({
                                    ...inviteForm,
                                    permissions: {
                                      ...inviteForm.permissions,
                                      [mod.key]: opt.value as AccessLevel,
                                    },
                                  })
                                }
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                                  active ? activeCls : 'text-muted hover:text-ink'
                                }`}
                              >
                                {shortLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </form>
        )}
      </Modal>
    </div>
  );
};
