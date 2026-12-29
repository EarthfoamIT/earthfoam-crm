import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckSquare,
  Inbox,
  Kanban,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Modal, StatusChip } from '@/components/ui';
import api from '@/lib/api';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/people', label: 'People', icon: Users },
  { to: '/opportunities', label: 'Opportunities', icon: Kanban },
  { to: '/emails', label: 'Customer Emails', icon: Inbox },
  { to: '/tasks', label: 'Follow-Ups', icon: CheckSquare },
  { to: '/campaigns', label: 'Email Lists & Campaigns', icon: Mail },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const Layout: React.FC = () => {
  const { user, division, setDivision, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileNav, setMobileNav] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    companies: any[];
    contacts: any[];
    opportunities: any[];
  }>({ companies: [], contacts: [], opportunities: [] });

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

  useEffect(() => {
    if (!searchOpen || !searchQuery.trim()) {
      setSearchResults({ companies: [], contacts: [], opportunities: [] });
      return;
    }
    const timer = setTimeout(() => {
      api
        .get(`/search?q=${encodeURIComponent(searchQuery.trim())}`)
        .then((res) => setSearchResults(res.data || { companies: [], contacts: [], opportunities: [] }))
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [searchOpen, searchQuery]);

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

      <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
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
              <span className="truncate">{item.label}</span>
            </NavLink>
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
    <div className="min-h-screen bg-surface flex">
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
        <header className="sticky top-0 z-20 h-12 bg-white/95 backdrop-blur border-b border-border-subtle px-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMobileNav(true)}
              className="lg:hidden p-1.5 rounded-lg hover:bg-surface-muted text-ink"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 h-8 px-3 rounded-full border border-border bg-surface-subtle text-xs text-muted hover:border-brand transition-colors w-52 sm:w-72"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="flex-1 text-left truncate">Search companies, people, deals...</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] font-bold bg-white border border-border rounded">
                Ctrl+K
              </kbd>
            </button>
          </div>

          {user?.role === 'SUPER_ADMIN' ? (
            <div className="flex items-center gap-0.5 bg-surface-muted p-0.5 rounded-full border border-border-subtle">
              {[
                { val: null, label: 'All' },
                { val: 3, label: 'Earthfoam (Export)' },
                { val: 7, label: 'Earthfoam (Retail)' },
              ].map((opt) => (
                <button
                  key={String(opt.val)}
                  onClick={() => setDivision(opt.val)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                    division === opt.val
                      ? 'bg-brand-solid text-white'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}
        </header>

        <main className="flex-1 p-3 max-w-[1650px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Cmd+K Search Modal */}
      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Quick Search"
        maxWidth="md"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-border px-3 h-9 bg-surface-subtle focus-within:border-brand">
            <Search className="w-4 h-4 text-muted" />
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search companies, contacts, or opportunities..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <div className="max-h-80 overflow-y-auto space-y-3">
            {searchResults.companies.length > 0 ? (
              <div>
                <div className="text-[10px] font-bold uppercase text-muted mb-1">Companies</div>
                {searchResults.companies.map((c) => (
                  <button
                    key={`c-${c.id}`}
                    onClick={() => {
                      setSearchOpen(false);
                      navigate(`/companies?open=${c.id}`);
                    }}
                    className="w-full text-left py-1.5 px-2 hover:bg-surface-muted rounded-lg flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-bold text-ink">{c.name}</div>
                      <div className="text-[11px] text-muted">
                        {[c.city, c.country].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <StatusChip label={c.customer_type} tone="brand" />
                  </button>
                ))}
              </div>
            ) : null}

            {searchResults.contacts.length > 0 ? (
              <div>
                <div className="text-[10px] font-bold uppercase text-muted mb-1">People</div>
                {searchResults.contacts.map((ct) => (
                  <button
                    key={`ct-${ct.id}`}
                    onClick={() => {
                      setSearchOpen(false);
                      navigate(ct.company_id ? `/companies?open=${ct.company_id}` : '/people');
                    }}
                    className="w-full text-left py-1.5 px-2 hover:bg-surface-muted rounded-lg flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-bold text-ink">{ct.full_name}</div>
                      <div className="text-[11px] text-muted">
                        {[ct.email, ct.company_name].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : null}

            {searchResults.opportunities.length > 0 ? (
              <div>
                <div className="text-[10px] font-bold uppercase text-muted mb-1">Opportunities</div>
                {searchResults.opportunities.map((op) => (
                  <button
                    key={`op-${op.id}`}
                    onClick={() => {
                      setSearchOpen(false);
                      navigate('/opportunities');
                    }}
                    className="w-full text-left py-1.5 px-2 hover:bg-surface-muted rounded-lg flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-bold text-ink">{op.title}</div>
                      <div className="text-[11px] text-muted">
                        {op.company_name} · {op.stage_name}
                      </div>
                    </div>
                    <span className="text-xs font-bold text-ink">
                      {op.currency} {Number(op.amount).toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </Modal>
    </div>
  );
};
