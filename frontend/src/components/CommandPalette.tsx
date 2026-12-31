import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  CheckSquare,
  Clock,
  Globe,
  Inbox,
  Kanban,
  LayoutDashboard,
  Mail,
  Search,
  Settings,
  Sparkles,
  TrendingUp,
  User,
  Users,
  X,
} from 'lucide-react';
import api from '@/lib/api';
import { formatDate } from '@/lib/date';
import { useAuth } from '@/context/AuthContext';
import { canAccess, type CrmModuleKey } from '@/lib/permissions';
import { StatusChip } from '@/components/ui';

interface RecentItem {
  id: string;
  label: string;
  sub?: string;
  to: string;
  kind: 'company' | 'person' | 'opportunity' | 'email' | 'place';
}

interface PaletteItem {
  key: string;
  section: string;
  label: string;
  sub?: string;
  badge?: string;
  badgeTone?: 'brand' | 'success' | 'warning' | 'neutral';
  icon: React.ReactNode;
  onSelect: () => void;
}

const RECENT_KEY = 'crm_recent_items';

const QUICK_ACTIONS: Array<{
  id: string;
  label: string;
  sub: string;
  keywords: string;
  to: string;
  module?: CrmModuleKey;
  icon: React.ReactNode;
}> = [
  {
    id: 'nav-dashboard',
    label: 'Go to Dashboard',
    sub: 'Overview, map, & monthly win forecast',
    keywords: 'home overview dashboard map forecast',
    to: '/',
    icon: <LayoutDashboard className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-companies',
    label: 'Go to Companies & Prospects',
    sub: 'Manage export & retail accounts',
    keywords: 'companies prospects customers accounts add import ai research icp',
    to: '/companies',
    module: 'companies',
    icon: <Building2 className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-prospecting',
    label: 'Go to AI Prospecting',
    sub: 'Discover new B2B buyers with live search & ICP scoring',
    keywords: 'ai prospecting leads find discover apollo icp search export',
    to: '/prospecting',
    module: 'companies',
    icon: <Sparkles className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-people',
    label: 'Go to People & Contacts',
    sub: 'Contacts, roles, & exhibition quick-add',
    keywords: 'people contacts exhibition quick add',
    to: '/people',
    module: 'people',
    icon: <Users className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-opportunities',
    label: 'Go to Pipeline (Opportunities)',
    sub: 'Kanban stages, close dates, & deal values',
    keywords: 'opportunities pipeline deals kanban stages',
    to: '/opportunities',
    module: 'opportunities',
    icon: <Kanban className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-emails',
    label: 'Go to Customer Emails',
    sub: 'Read synced threads, attachments, & AI summaries',
    keywords: 'emails inbox threads attachments messages ai summarize',
    to: '/emails',
    module: 'companies',
    icon: <Inbox className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-tasks',
    label: 'Go to Follow-Ups',
    sub: 'Scheduled opportunity follow-ups & tasks',
    keywords: 'tasks followups follow-ups reminders',
    to: '/tasks',
    icon: <CheckSquare className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-events',
    label: 'Go to Events & Holidays',
    sub: 'Country holidays, global days & AI greetings',
    keywords: 'events holidays calendar greetings global campaign',
    to: '/events',
    icon: <CalendarDays className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-campaigns',
    label: 'New Email Campaign / BCC & AI Greeting',
    sub: 'Filter audience, copy BCC, & generate AI greeting cards',
    keywords: 'campaigns bulk email bcc greeting ai card export excel list filter',
    to: '/campaigns',
    module: 'campaigns',
    icon: <Mail className="w-4 h-4 text-brand-text" />,
  },
  {
    id: 'nav-settings',
    label: 'Open Settings & Team Access',
    sub: 'Users, teams, signatures, & ERP sync',
    keywords: 'settings users teams signature invite erp',
    to: '/settings',
    icon: <Settings className="w-4 h-4 text-brand-text" />,
  },
];

function loadRecents(): RecentItem[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecent(item: RecentItem) {
  try {
    const prev = loadRecents().filter((x) => x.id !== item.id);
    localStorage.setItem(RECENT_KEY, JSON.stringify([item, ...prev].slice(0, 5)));
  } catch {
    // ignore storage errors
  }
}

const HighlightText: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const q = query.trim();
  if (!q || !text) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length === 1) return <>{text}</>;
  const lowerQ = q.toLowerCase();
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === lowerQ ? (
          <mark
            key={i}
            className="bg-[#FDE4DC] text-ink font-extrabold rounded-[3px] px-0.5"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  );
};

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenCopilot?: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onOpenCopilot,
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recents, setRecents] = useState<RecentItem[]>([]);
  const [results, setResults] = useState<{
    companies: any[];
    contacts: any[];
    opportunities: any[];
    emails: any[];
    places: any[];
  }>({ companies: [], contacts: [], opportunities: [], emails: [], places: [] });

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const lastNavWasKeyboardRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setRecents(loadRecents());
    setResults({ companies: [], contacts: [], opportunities: [], emails: [], places: [] });
    setTimeout(() => inputRef.current?.focus(), 10);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ companies: [], contacts: [], opportunities: [], emails: [], places: [] });
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .get(`/search?q=${encodeURIComponent(trimmed)}`)
        .then((res) =>
          setResults(
            res.data || { companies: [], contacts: [], opportunities: [], emails: [], places: [] },
          ),
        )
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 150);
    return () => clearTimeout(timer);
  }, [open, query]);

  const flatItems = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const items: PaletteItem[] = [];

    if (!trimmed) {
      for (const r of recents) {
        items.push({
          key: `recent-${r.id}`,
          section: 'Recent',
          label: r.label,
          sub: r.sub,
          icon: <Clock className="w-4 h-4 text-muted" />,
          onSelect: () => {
            onClose();
            navigate(r.to);
          },
        });
      }
      if (onOpenCopilot) {
        items.push({
          key: 'action-ask-copilot',
          section: 'Quick Actions',
          label: 'Ask CRM Copilot (AI)',
          sub: 'Ask plain-English questions across accounts, deals & emails',
          icon: <Sparkles className="w-4 h-4 text-brand-text" />,
          onSelect: () => {
            onClose();
            onOpenCopilot();
          },
        });
      }
      for (const a of QUICK_ACTIONS.filter((act) => !act.module || canAccess(user, act.module, 'VIEW'))) {
        items.push({
          key: a.id,
          section: 'Quick Actions',
          label: a.label,
          sub: a.sub,
          icon: a.icon,
          onSelect: () => {
            onClose();
            navigate(a.to);
          },
        });
      }
      return items;
    }

    const matchingActions = QUICK_ACTIONS.filter(
      (a) =>
        (!a.module || canAccess(user, a.module, 'VIEW')) &&
        (a.label.toLowerCase().includes(trimmed) || a.keywords.includes(trimmed)),
    );
    if (
      onOpenCopilot &&
      ('ask crm copilot ai chat question search'.includes(trimmed) ||
        'copilot'.includes(trimmed))
    ) {
      items.push({
        key: 'action-ask-copilot',
        section: 'Actions',
        label: 'Ask CRM Copilot (AI)',
        sub: 'Ask plain-English questions across accounts, deals & emails',
        icon: <Sparkles className="w-4 h-4 text-brand-text" />,
        onSelect: () => {
          onClose();
          onOpenCopilot();
        },
      });
    }
    for (const a of matchingActions) {
      items.push({
        key: a.id,
        section: 'Actions',
        label: a.label,
        sub: a.sub,
        icon: a.icon,
        onSelect: () => {
          onClose();
          navigate(a.to);
        },
      });
    }

    for (const p of results.places || []) {
      const to =
        p.kind === 'region'
          ? `/companies?region=${encodeURIComponent(p.label)}`
          : `/companies?country=${encodeURIComponent(p.label)}`;
      items.push({
        key: `place-${p.kind}-${p.label}`,
        section: 'Countries & Regions',
        label: p.label,
        sub: p.sub,
        badge: `${p.count} accounts`,
        badgeTone: 'neutral',
        icon: <Globe className="w-4 h-4 text-[#075985]" />,
        onSelect: () => {
          saveRecent({ id: `place-${p.kind}-${p.label}`, label: p.label, sub: p.sub, to, kind: 'place' });
          onClose();
          navigate(to);
        },
      });
    }

    for (const c of results.companies || []) {
      const to = `/companies?open=${c.id}`;
      const sub = [c.city, c.country, c.erp_customer_code ? `ERP: ${c.erp_customer_code}` : null]
        .filter(Boolean)
        .join(' · ');
      items.push({
        key: `c-${c.id}`,
        section: 'Companies',
        label: c.name,
        sub,
        badge: c.customer_type,
        badgeTone: c.customer_type === 'CURRENT' ? 'success' : 'brand',
        icon: <Building2 className="w-4 h-4 text-brand-text" />,
        onSelect: () => {
          saveRecent({ id: `c-${c.id}`, label: c.name, sub, to, kind: 'company' });
          onClose();
          navigate(to);
        },
      });
    }

    for (const ct of results.contacts || []) {
      const to = ct.company_id ? `/companies?open=${ct.company_id}` : '/people';
      const sub = [ct.email || ct.phone, ct.company_name].filter(Boolean).join(' · ');
      items.push({
        key: `ct-${ct.id}`,
        section: 'People',
        label: ct.full_name,
        sub,
        icon: <User className="w-4 h-4 text-muted" />,
        onSelect: () => {
          saveRecent({ id: `ct-${ct.id}`, label: ct.full_name, sub, to, kind: 'person' });
          onClose();
          navigate(to);
        },
      });
    }

    for (const op of results.opportunities || []) {
      const to = `/opportunities?open=${op.id}`;
      const sub = `${op.company_name || '—'} · ${op.stage_name || '—'} · ${Number(op.win_probability || 0)}% win`;
      items.push({
        key: `op-${op.id}`,
        section: 'Opportunities',
        label: op.title,
        sub,
        badge: `${op.currency} ${Number(op.amount || 0).toLocaleString()}`,
        badgeTone: Number(op.win_probability || 0) >= 70 ? 'success' : 'neutral',
        icon: <TrendingUp className="w-4 h-4 text-[#166534]" />,
        onSelect: () => {
          saveRecent({ id: `op-${op.id}`, label: op.title, sub, to, kind: 'opportunity' });
          onClose();
          navigate(to);
        },
      });
    }

    for (const em of results.emails || []) {
      const to = `/emails?companyId=${em.company_id}&q=${encodeURIComponent(em.subject || '')}`;
      const sub = [em.company_name, em.from_email, formatDate(em.sent_at)].filter(Boolean).join(' · ');
      items.push({
        key: `em-${em.id}`,
        section: 'Customer Emails',
        label: em.subject || '(No subject)',
        sub,
        icon: <Inbox className="w-4 h-4 text-[#075985]" />,
        onSelect: () => {
          saveRecent({ id: `em-${em.id}`, label: em.subject || '(No subject)', sub, to, kind: 'email' });
          onClose();
          navigate(to);
        },
      });
    }

    return items;
  }, [query, recents, results, navigate, onClose]);

  useEffect(() => {
    itemRefs.current = itemRefs.current.slice(0, flatItems.length);
    setActiveIndex(0);
  }, [flatItems.length, query]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const handlePaletteKey = (e: React.KeyboardEvent | KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      lastNavWasKeyboardRef.current = true;
      setActiveIndex((prev) => (flatItems.length ? (prev + 1) % flatItems.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      lastNavWasKeyboardRef.current = true;
      setActiveIndex((prev) =>
        flatItems.length ? (prev - 1 + flatItems.length) % flatItems.length : 0,
      );
    } else if (e.key === 'Enter' && flatItems[activeIndex]) {
      e.preventDefault();
      e.stopPropagation();
      flatItems[activeIndex].onSelect();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target === inputRef.current) return;
      handlePaletteKey(e);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, flatItems, activeIndex, onClose]);

  if (!open) return null;

  let lastSection = '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-border-subtle overflow-hidden flex flex-col">
        {/* Input bar */}
        <div className="flex items-center gap-2.5 px-3.5 h-11 border-b border-border-subtle bg-surface-subtle">
          <Search className="w-4 h-4 text-muted shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handlePaletteKey}
            placeholder="Search companies, people, deals, emails, countries, or jump..."
            className="w-full bg-transparent text-xs text-ink placeholder:text-muted focus:outline-none"
          />
          {loading ? (
            <span className="text-[10px] font-semibold text-muted shrink-0">Searching...</span>
          ) : null}
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded hover:bg-surface-muted text-muted"
              title="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </div>

        {/* Results */}
        <div
          className="max-h-[55vh] overflow-y-auto p-2 space-y-0.5"
          onMouseMove={() => {
            lastNavWasKeyboardRef.current = false;
          }}
        >
          {flatItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted">
              {loading ? 'Searching CRM...' : `No matches for "${query.trim()}"`}
            </div>
          ) : (
            flatItems.map((item, idx) => {
              const showSection = item.section !== lastSection;
              lastSection = item.section;
              const isActive = idx === activeIndex;
              return (
                <React.Fragment key={item.key}>
                  {showSection ? (
                    <div className="flex items-center justify-between px-2 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                      <span>{item.section}</span>
                      {item.section === 'Recent' ? (
                        <button
                          type="button"
                          onClick={() => {
                            localStorage.removeItem(RECENT_KEY);
                            setRecents([]);
                          }}
                          className="text-[10px] font-semibold text-muted hover:text-ink normal-case"
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <button
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    onMouseEnter={() => {
                      if (!lastNavWasKeyboardRef.current) setActiveIndex(idx);
                    }}
                    onClick={item.onSelect}
                    className={`w-full text-left py-2 px-2.5 rounded-xl flex items-center justify-between gap-2.5 transition-colors ${
                      isActive
                        ? 'bg-brand-bg ring-1 ring-[#EA805C]/40'
                        : 'hover:bg-surface-muted'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-white border border-border-subtle flex items-center justify-center shrink-0">
                        {item.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-ink truncate">
                          <HighlightText text={item.label} query={query} />
                        </div>
                        {item.sub ? (
                          <div className="text-[11px] text-muted truncate">
                            <HighlightText text={item.sub} query={query} />
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.badge ? (
                        <StatusChip label={item.badge} tone={item.badgeTone || 'neutral'} />
                      ) : null}
                      {isActive ? (
                        <span className="text-[10px] font-bold text-brand-text bg-white border border-[#EA805C]/30 rounded px-1.5 py-0.5">
                          ↵
                        </span>
                      ) : null}
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer hints */}
        <div className="px-3.5 py-2 border-t border-border-subtle bg-surface-subtle flex items-center justify-between text-[10px] text-muted">
          <span>↑↓ Navigate · ↵ Open · Esc Close</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
