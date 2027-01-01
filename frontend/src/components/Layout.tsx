import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  CalendarDays,
  CheckSquare,
  Gift,
  Inbox,
  Kanban,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Search,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess, type CrmModuleKey } from '@/lib/permissions';
import { StatusChip } from '@/components/ui';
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
      { to: '/greetings', label: 'Greetings', icon: Gift, module: 'campaigns' },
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
  const { user, division, setDivision, logout } = useAuth();
  const navigate = useNavigate();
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

        <main className="flex-1 p-3 max-w-[1650px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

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
