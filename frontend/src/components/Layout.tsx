import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Inbox,
  Kanban,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess, type CrmModuleKey } from '@/lib/permissions';
import { Button, Modal, StatusChip } from '@/components/ui';
import { CommandPalette } from '@/components/CommandPalette';
import { AskCrmCopilot } from '@/components/AskCrmCopilot';

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{
    to: string;
    label: string;
    icon: any;
    module?: CrmModuleKey;
  }>;
}> = [
  {
    title: 'CRM',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/companies', label: 'Companies', icon: Building2, module: 'companies' },
      { to: '/people', label: 'People', icon: Users, module: 'people' },
      { to: '/opportunities', label: 'Opportunities', icon: Kanban, module: 'opportunities' },
    ],
  },
  {
    title: 'Outreach & AI',
    items: [
      { to: '/prospecting', label: 'AI Prospecting', icon: Sparkles, module: 'companies' },
      { to: '/emails', label: 'Customer Emails', icon: Inbox, module: 'companies' },
      { to: '/campaigns', label: 'Campaigns', icon: Mail, module: 'campaigns' },
      { to: '/events', label: 'Events & Holidays', icon: CalendarDays },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { to: '/tasks', label: 'Follow-Ups', icon: CheckSquare },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const Layout: React.FC = () => {
  const { user, division, setDivision, newDeviceAlert, dismissNewDeviceAlert, refreshProfile, logout } =
    useAuth();
  const navigate = useNavigate();
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwSuccess, setPwSuccess] = useState(false);

  const forcePasswordChange = Boolean(user?.password_expired || user?.must_change_password);
  const isPwModalOpen = pwOpen || forcePasswordChange;

  const { data: pwPolicy } = useQuery({
    queryKey: ['auth-password-policy'],
    enabled: isPwModalOpen,
    staleTime: 60_000,
    queryFn: async () => (await api.get('/auth/password-policy')).data,
  });

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess(false);
    if (newPw !== confirmPw) {
      setPwError('New password and confirmation do not match.');
      return;
    }
    setPwSaving(true);
    try {
      await api.post('/auth/change-password', {
        current_password: currentPw,
        new_password: newPw,
      });
      setPwSuccess(true);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      await refreshProfile();
      setTimeout(() => {
        setPwOpen(false);
        setPwSuccess(false);
      }, 900);
    } catch (err: any) {
      setPwError(err?.response?.data?.message || 'Failed to update password.');
    } finally {
      setPwSaving(false);
    }
  };
  const [mobileNav, setMobileNav] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);

  const { data: briefMeta } = useQuery({
    queryKey: ['dashboard-ai-brief', division, user?.id],
    enabled: Boolean(user?.id),
    staleTime: 60_000,
    queryFn: async () => {
      const q = division ? `?division=${division}` : '';
      const res = await api.get(`/dashboard/ai-brief${q}`);
      return res.data;
    },
  });

  const overdueBadge = Number(briefMeta?.metrics?.overdue_tasks_count || 0);
  const unansweredBadge = Number(briefMeta?.metrics?.unanswered_count || 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navContent = (
    <div className="flex flex-col h-full">
      <div className="px-3.5 py-3 flex items-center gap-2.5 border-b border-border-subtle">
        <div className="h-8 w-8 rounded-lg bg-white border border-border-subtle flex items-center justify-center p-1 shrink-0">
          <img src="/earthfoam-logo.png" alt="Earthfoam" className="w-full h-full object-contain" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-ink truncate leading-tight">Earthfoam CRM</div>
          <div className="text-[11px] text-muted truncate">
            {user?.role === 'SUPER_ADMIN'
              ? 'Global (Export + Retail)'
              : user?.erp_company_id === 7
                ? 'Earthfoam (Retail)'
                : 'Earthfoam (Export)'}
          </div>
        </div>
      </div>

      <nav className="flex-1 p-2 space-y-2 overflow-y-auto">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter(
            (item) => !item.module || canAccess(user, item.module, 'VIEW'),
          );
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.title} className="space-y-0.5">
              <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-muted">
                {group.title}
              </div>
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const badgeCount =
                  item.to === '/tasks'
                    ? overdueBadge
                    : item.to === '/emails'
                      ? unansweredBadge
                      : 0;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileNav(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
                        isActive
                          ? 'bg-brand-bg text-brand-text'
                          : 'text-body hover:bg-surface-muted'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate flex-1">{item.label}</span>
                    {badgeCount > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] text-[10px] font-extrabold leading-none">
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    ) : null}
                  </NavLink>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="p-2.5 border-t border-border-subtle space-y-1.5">
        <div className="px-1.5">
          <div className="text-xs font-bold text-ink truncate">{user?.full_name}</div>
          <div className="text-[11px] text-muted truncate">{user?.email}</div>
          <StatusChip label={user?.role || 'REP'} tone="brand" className="mt-1" />
        </div>
        <button
          type="button"
          onClick={() => {
            setPwError('');
            setPwSuccess(false);
            setPwOpen(true);
          }}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-muted hover:bg-surface-muted hover:text-ink"
        >
          <KeyRound className="w-3.5 h-3.5" />
          Change Password
        </button>
        <button
          onClick={logout}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-muted hover:bg-surface-muted hover:text-ink"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface flex overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-56 shrink-0 bg-white border-r border-border-subtle">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {/* Mobile Sidebar */}
      {mobileNav ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/30" onClick={() => setMobileNav(false)} />
          <aside className="relative z-10 w-60 bg-white h-full shadow-2xl">
            <button
              onClick={() => setMobileNav(false)}
              className="absolute right-3 top-3 p-1 text-muted"
            >
              <X className="w-5 h-5" />
            </button>
            {navContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 min-h-12 py-1.5 bg-white/95 backdrop-blur border-b border-border-subtle px-3 sm:px-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              onClick={() => setMobileNav(true)}
              className="lg:hidden p-1.5 rounded-lg hover:bg-surface-muted text-ink shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 h-8 px-3 rounded-full border border-border bg-surface-subtle text-xs text-muted hover:border-brand transition-colors flex-1 min-w-0 max-w-xs"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 text-left truncate">Search companies, people, deals...</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] font-bold bg-white border border-border rounded">
                Ctrl+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setCopilotOpen(true)}
              className="flex items-center gap-1.5 h-8 px-3 rounded-full bg-brand-bg text-brand-text border border-brand/25 hover:bg-brand-solid hover:text-white text-xs font-bold transition-colors shrink-0"
              title="Ask Earthfoam CRM Copilot"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>
          </div>

          {user?.role === 'SUPER_ADMIN' ? (
            <div className="flex items-center gap-0.5 bg-surface-muted p-0.5 rounded-full border border-border-subtle shrink-0">
              {[
                { val: null, label: 'All', short: 'All' },
                { val: 3, label: 'Earthfoam (Export)', short: 'Export' },
                { val: 7, label: 'Earthfoam (Retail)', short: 'Retail' },
              ].map((opt) => (
                <button
                  key={String(opt.val)}
                  onClick={() => setDivision(opt.val)}
                  className={`px-2 sm:px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    division === opt.val
                      ? 'bg-brand-solid text-white'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <span className="sm:hidden">{opt.short}</span>
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              ))}
            </div>
          ) : null}
        </header>

        <main className="flex-1 p-3 max-w-[1650px] w-full mx-auto space-y-3">
          {newDeviceAlert ? (
            <div className="rounded-xl border border-[#F59E0B] bg-[#FFFBEB] px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0" />
                <div className="text-[#92400E]">
                  <span className="font-bold">New device sign-in detected</span>
                  {newDeviceAlert.ip ? ` from ${newDeviceAlert.ip}` : ''}. If this wasn&apos;t you,
                  change your password immediately.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outlined"
                  onClick={() => {
                    setPwError('');
                    setPwOpen(true);
                  }}
                >
                  Change Password
                </Button>
                <button
                  type="button"
                  onClick={dismissNewDeviceAlert}
                  className="text-[11px] font-semibold text-[#92400E] hover:underline"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : null}
          <Outlet />
        </main>
      </div>

      <Modal
        open={isPwModalOpen}
        onClose={() => {
          if (!forcePasswordChange) setPwOpen(false);
        }}
        title={forcePasswordChange ? 'Password Update Required' : 'Change Password'}
        subtitle={
          forcePasswordChange
            ? 'Your password has expired or requires rotation under company security policy.'
            : 'Update your Earthfoam CRM password.'
        }
      >
        <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
          {pwError ? (
            <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] font-semibold">
              {pwError}
            </div>
          ) : null}
          {pwSuccess ? (
            <div className="p-2 rounded-lg bg-[#DCFCE7] text-[#166534] font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Password updated successfully.
            </div>
          ) : null}
          <div>
            <label className="font-bold text-ink block mb-1">Current Password *</label>
            <input
              type="password"
              required
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">New Password *</label>
            <input
              type="password"
              required
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Confirm New Password *</label>
            <input
              type="password"
              required
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          {pwPolicy ? (
            <div className="p-2.5 rounded-lg bg-surface-subtle border border-border-subtle space-y-1 text-[11px]">
              <div className="font-bold text-ink mb-1">Password Requirements</div>
              {[
                {
                  ok: newPw.length >= (pwPolicy.min_length || 10),
                  label: `At least ${pwPolicy.min_length || 10} characters`,
                },
                pwPolicy.require_uppercase
                  ? { ok: /[A-Z]/.test(newPw), label: 'Uppercase letter (A-Z)' }
                  : null,
                pwPolicy.require_lowercase
                  ? { ok: /[a-z]/.test(newPw), label: 'Lowercase letter (a-z)' }
                  : null,
                pwPolicy.require_number
                  ? { ok: /[0-9]/.test(newPw), label: 'Number (0-9)' }
                  : null,
                pwPolicy.require_symbol
                  ? { ok: /[^A-Za-z0-9\s]/.test(newPw), label: 'Special symbol (!@#$%)' }
                  : null,
                pwPolicy.password_history_count > 0
                  ? {
                      ok: true,
                      label: `Cannot reuse your last ${pwPolicy.password_history_count} passwords`,
                    }
                  : null,
              ]
                .filter(Boolean)
                .map((r: any, idx) => (
                  <div
                    key={idx}
                    className={r.ok && newPw ? 'text-[#067647] font-semibold' : 'text-muted'}
                  >
                    {r.ok && newPw ? '✓ ' : '• '}
                    {r.label}
                  </div>
                ))}
            </div>
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            {!forcePasswordChange ? (
              <Button type="button" variant="outlined" onClick={() => setPwOpen(false)}>
                Cancel
              </Button>
            ) : null}
            <Button type="submit" variant="primary" loading={pwSaving}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onOpenCopilot={() => {
          setSearchOpen(false);
          setCopilotOpen(true);
        }}
      />
      <AskCrmCopilot open={copilotOpen} onClose={() => setCopilotOpen(false)} />
    </div>
  );
};
