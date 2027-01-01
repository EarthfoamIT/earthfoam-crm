import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Globe, Mail, Plus, Sparkles, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, Modal, SearchSelect, Skeleton, StatusChip } from '@/components/ui';
import { canAccess } from '@/lib/permissions';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const CATEGORY_META: Record<
  string,
  { label: string; tone: 'brand' | 'info' | 'neutral' | 'success' | 'warning' }
> = {
  GREETING: { label: 'Key Greeting', tone: 'brand' },
  INTERNATIONAL: { label: 'International Day', tone: 'info' },
  TRADE_SHOW: { label: 'Trade Show / Custom', tone: 'success' },
  OFFICE_CLOSED: { label: 'Office Closed', tone: 'neutral' },
  HIDDEN: { label: 'Hidden', tone: 'warning' },
};

function formatEventCountries(ev: any): { short: string; full: string } {
  const list: string[] = Array.isArray(ev?.countries) && ev.countries.length > 0
    ? ev.countries
    : String(ev?.country || 'GLOBAL').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.length === 0 || list[0] === 'GLOBAL') {
    return { short: 'Global (All Countries)', full: 'Global (All Countries)' };
  }
  if (list.length <= 3) {
    const joined = list.join(', ');
    return { short: joined, full: joined };
  }
  return {
    short: `${list.slice(0, 3).join(', ')} +${list.length - 3} more`,
    full: list.join(', '),
  };
}

function formatCountdown(daysUntil: number): { label: string; tone: 'brand' | 'warning' | 'neutral' } {
  if (daysUntil <= 0) return { label: 'Today', tone: 'brand' };
  if (daysUntil === 1) return { label: 'Tomorrow', tone: 'brand' };
  if (daysUntil <= 7) return { label: `In ${daysUntil}d`, tone: 'warning' };
  return { label: `In ${daysUntil}d`, tone: 'neutral' };
}

export const EventsPage: React.FC = () => {
  const { division, user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
  const canViewCampaigns = canAccess(user, 'campaigns', 'VIEW');

  const [days, setDays] = useState('90');
  const [countryFilter, setCountryFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [includeOfficeClosed, setIncludeOfficeClosed] = useState(false);
  const [includeHidden, setIncludeHidden] = useState(false);

  const [customOpen, setCustomOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updatingKeys, setUpdatingKeys] = useState<Record<string, boolean>>({});
  const [customForm, setCustomForm] = useState({
    title: '',
    country: 'GLOBAL',
    event_date: '',
    category: 'TRADE_SHOW',
    suggested_subject: '',
    notes: '',
  });

  const { data: allCountries = [] } = useQuery({
    queryKey: ['countries'],
    queryFn: async () => (await api.get('/countries')).data,
  });

  const eventsQueryKey = [
    'crm-events',
    division,
    days,
    countryFilter,
    categoryFilter,
    includeOfficeClosed,
    includeHidden,
  ];

  const { data, isLoading } = useQuery({
    queryKey: eventsQueryKey,
    queryFn: async () => {
      const p = new URLSearchParams({
        days,
        includeOfficeClosed: String(includeOfficeClosed),
        includeHidden: String(includeHidden),
      });
      if (division) p.set('division', String(division));
      if (countryFilter) p.set('country', countryFilter);
      if (categoryFilter && categoryFilter !== 'ALL') p.set('category', categoryFilter);
      return (await api.get(`/events?${p.toString()}`)).data;
    },
  });

  const events = data?.events || [];
  const activeCountries = data?.countries || [];

  const countryOptions = useMemo(
    () => [
      { value: 'GLOBAL', label: 'Global (All Countries)' },
      ...activeCountries.map((c: any) => ({
        value: c.country,
        label: c.country,
        sublabel: `${c.count} account(s)`,
      })),
    ],
    [activeCountries],
  );

  const customCountryOptions = useMemo(
    () => [
      { value: 'GLOBAL', label: 'Global (All Countries)' },
      ...allCountries.map((c: any) => ({
        value: c.country,
        label: c.country,
        sublabel: c.region,
      })),
    ],
    [allCountries],
  );

  const groupedByMonth = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const ev of events) {
      const monthKey = String(ev.event_date || '').slice(0, 7);
      if (!map.has(monthKey)) map.set(monthKey, []);
      map.get(monthKey)!.push(ev);
    }
    return Array.from(map.entries()).map(([monthKey, items]) => {
      const [y, m] = monthKey.split('-');
      const idx = Number(m) - 1;
      const label = idx >= 0 && idx < 12 ? `${MONTH_NAMES[idx]} ${y}` : monthKey;
      return { monthKey, label, items };
    });
  }, [events]);

  const getEventRowKey = (ev: any) =>
    `${ev.event_key || ''}:${ev.event_date || ''}:${ev.id || ''}`;

  const handleTierChange = async (ev: any, nextCategory: string) => {
    const rowKey = getEventRowKey(ev);
    const prevData = qc.getQueryData<any>(eventsQueryKey);

    setUpdatingKeys((prev) => ({ ...prev, [rowKey]: true }));

    // Optimistic update: update category (or remove row if it no longer matches active filters)
    qc.setQueryData(eventsQueryKey, (old: any) => {
      if (!old || !Array.isArray(old.events)) return old;
      const matchesTarget = (item: any) => getEventRowKey(item) === rowKey;
      const nextEvents =
        nextCategory === 'DELETE'
          ? old.events.filter((item: any) => !matchesTarget(item))
          : old.events
              .map((item: any) =>
                matchesTarget(item) ? { ...item, category: nextCategory } : item,
              )
              .filter((item: any) => {
                if (!matchesTarget(item)) return true;
                if (nextCategory === 'HIDDEN' && !includeHidden) return false;
                if (nextCategory === 'OFFICE_CLOSED' && !includeOfficeClosed) return false;
                if (categoryFilter !== 'ALL' && nextCategory !== categoryFilter) return false;
                return true;
              });
      return { ...old, events: nextEvents };
    });

    try {
      if (ev.is_custom && nextCategory === 'DELETE') {
        await api.delete(`/events/${ev.id}`);
      } else {
        await api.post('/events/override', {
          event_key: ev.event_key,
          title: ev.title,
          country: ev.country,
          event_date: ev.event_date,
          category: nextCategory,
          suggested_subject: ev.suggested_subject,
        });
      }
      qc.invalidateQueries({ queryKey: ['crm-events'] });
      qc.invalidateQueries({ queryKey: ['dashboard-upcoming-events'] });
    } catch {
      qc.setQueryData(eventsQueryKey, prevData);
    } finally {
      setUpdatingKeys((prev) => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      });
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/events/custom', customForm);
      setCustomOpen(false);
      setCustomForm({
        title: '',
        country: 'GLOBAL',
        event_date: '',
        category: 'TRADE_SHOW',
        suggested_subject: '',
        notes: '',
      });
      qc.invalidateQueries({ queryKey: ['crm-events'] });
    } finally {
      setSaving(false);
    }
  };

  const openCampaignForEvent = (ev: any, autoGenerate = false) => {
    const p = new URLSearchParams();
    const list: string[] = Array.isArray(ev?.countries) && ev.countries.length > 0
      ? ev.countries
      : String(ev?.country || '').split(',').map((s) => s.trim()).filter(Boolean);
    const nonGlobal = list.filter((c) => c && c !== 'GLOBAL');
    if (nonGlobal.length > 0) {
      p.set('country', nonGlobal.join(','));
    }
    if (ev.title) {
      p.set('event', ev.title);
    }
    if (ev.suggested_subject) {
      p.set('subject', ev.suggested_subject);
    }
    if (autoGenerate) {
      p.set('autoGenerate', '1');
    }
    navigate(`/greetings?${p.toString()}`);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">Customer Events &amp; Holidays</h1>
          <p className="text-[11px] text-muted">
            Upcoming key holidays, international days &amp; trade shows across your customer countries
          </p>
        </div>
        {isAdmin ? (
          <Button variant="primary" size="sm" onClick={() => setCustomOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            Add Custom Event
          </Button>
        ) : null}
      </div>

      {/* Filter Bar */}
      <Card>
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <div className="inline-flex rounded-full border border-border bg-surface-subtle p-0.5">
            {[
              { value: '30', label: 'Next 30d' },
              { value: '90', label: 'Next 90d' },
              { value: '365', label: 'Next 12m' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDays(opt.value)}
                className={`px-2.5 py-1 rounded-full font-semibold transition-colors ${
                  days === opt.value
                    ? 'bg-brand-solid text-white'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <SearchSelect
            size="sm"
            value={countryFilter}
            onChange={setCountryFilter}
            options={countryOptions}
            placeholder="All Countries"
            className="w-48"
          />

          <div className="flex items-center gap-1 flex-wrap">
            {[
              { id: 'ALL', label: 'All Celebrated' },
              { id: 'GREETING', label: 'Key Greetings' },
              { id: 'INTERNATIONAL', label: 'International' },
              { id: 'TRADE_SHOW', label: 'Trade Shows' },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setCategoryFilter(pill.id)}
                className={`px-2.5 py-1 rounded-full font-semibold border transition-colors ${
                  categoryFilter === pill.id
                    ? 'bg-brand-soft text-brand-text border-brand/40'
                    : 'bg-white border-border text-muted hover:text-ink'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 ml-auto text-xs font-semibold text-body cursor-pointer">
            <input
              type="checkbox"
              checked={includeOfficeClosed}
              onChange={(e) => setIncludeOfficeClosed(e.target.checked)}
              className="accent-[#EA805C]"
            />
            Include Office-Closed Holidays
          </label>

          {isAdmin ? (
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={includeHidden}
                onChange={(e) => setIncludeHidden(e.target.checked)}
                className="accent-[#EA805C]"
              />
              Show Hidden
            </label>
          ) : null}
        </div>
      </Card>

      {/* Month-Grouped Timeline */}
      {isLoading ? (
        <Card title="Loading Upcoming Events">
          <div className="divide-y divide-border-subtle">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={`sk-ev-row-${i}`} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <Skeleton className="w-11 h-11 rounded-xl shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-3.5 w-48" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                </div>
                <Skeleton className="h-7 w-28 rounded-full shrink-0" />
              </div>
            ))}
          </div>
        </Card>
      ) : groupedByMonth.length === 0 ? (
        <Card>
          <div className="py-10 text-center text-xs text-muted space-y-1.5">
            <CalendarDays className="w-7 h-7 mx-auto text-muted/60" />
            <div className="font-semibold text-ink">No events match these filters</div>
            <p>Try expanding the timeframe to Next 90d or Next 12m, or clearing the country filter.</p>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {groupedByMonth.map((group) => (
            <Card
              key={group.monthKey}
              title={group.label}
              subtitle={`${group.items.length} event(s)`}
            >
              <div className="divide-y divide-border-subtle">
                {group.items.map((ev: any) => {
                  const [, mStr, dStr] = String(ev.event_date).split('-');
                  const monthShort = SHORT_MONTHS[Number(mStr) - 1] || mStr;
                  const meta = CATEGORY_META[ev.category] || CATEGORY_META.GREETING;
                  const countdown = formatCountdown(Number(ev.days_until || 0));
                  const isIntl = ev.category === 'INTERNATIONAL';
                  const rowKey = getEventRowKey(ev);
                  const isRowUpdating = Boolean(updatingKeys[rowKey]);

                  return (
                    <div
                      key={ev.event_key}
                      className={`py-2.5 flex items-center justify-between gap-3 flex-wrap ${
                        isIntl
                          ? 'bg-[#F0F9FF]/80 border-l-4 border-l-[#0284C7] rounded-lg px-2.5 -mx-2.5'
                          : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* Date Tile */}
                        <div
                          className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 ${
                            isIntl
                              ? 'bg-[#E0F2FE] border-[#0284C7]/25'
                              : 'bg-surface-subtle border-border-subtle'
                          }`}
                        >
                          <span
                            className={`text-[9px] font-extrabold tracking-wider uppercase leading-none ${
                              isIntl ? 'text-[#075985]' : 'text-brand-text'
                            }`}
                          >
                            {monthShort}
                          </span>
                          <span className="text-sm font-extrabold text-ink leading-tight">
                            {dStr}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-extrabold text-ink">{ev.title}</span>
                            <StatusChip label={countdown.label} tone={countdown.tone} />
                            <StatusChip label={meta.label} tone={meta.tone} />
                            {isIntl ? (
                              <StatusChip label="Global Campaign · Post" tone="info" />
                            ) : null}
                          </div>
                          <div className="text-[11px] text-muted mt-0.5 flex items-center gap-2 flex-wrap">
                            {(() => {
                              const cfmt = formatEventCountries(ev);
                              return (
                                <span
                                  className="inline-flex items-center gap-1 font-semibold text-body"
                                  title={cfmt.full}
                                >
                                  <Globe className="w-3 h-3 text-muted" />
                                  {cfmt.short}
                                </span>
                              );
                            })()}
                            <span>·</span>
                            <span>{ev.account_count} account(s)</span>
                            {ev.notes ? (
                              <>
                                <span>·</span>
                                <span className="truncate">{ev.notes}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        {isAdmin ? (
                          <div className="flex items-center gap-1.5">
                            {isRowUpdating && (
                              <span className="text-[10px] font-semibold text-muted">
                                Saving...
                              </span>
                            )}
                            <select
                              aria-label="Priority tier"
                              value={ev.category}
                              disabled={isRowUpdating}
                              onChange={(e) => void handleTierChange(ev, e.target.value)}
                              className="h-7 rounded-lg border border-border bg-white px-2 text-[11px] font-semibold text-body disabled:opacity-60 disabled:cursor-wait"
                            >
                              <option value="GREETING">Key Greeting</option>
                              <option value="INTERNATIONAL">International</option>
                              <option value="TRADE_SHOW">Trade Show</option>
                              <option value="OFFICE_CLOSED">Office Closed</option>
                              <option value="HIDDEN">Hidden</option>
                            </select>
                          </div>
                        ) : null}
                        {isAdmin && ev.is_custom && ev.id ? (
                          <button
                            type="button"
                            disabled={isRowUpdating}
                            onClick={() => void handleTierChange(ev, 'DELETE')}
                            className="p-1.5 rounded-lg text-muted hover:text-[#B42318] hover:bg-[#FDE8E7] disabled:opacity-50"
                            title="Delete custom event"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                        {canViewCampaigns && ev.category !== 'HIDDEN' ? (
                          <div className="flex items-center gap-1.5">
                            <Button
                              variant="outlined"
                              size="sm"
                              onClick={() => openCampaignForEvent(ev, false)}
                            >
                              <Mail className="w-3.5 h-3.5" />
                              Prepare Greeting
                            </Button>
                            <Button
                              variant="tonal"
                              size="sm"
                              onClick={() => openCampaignForEvent(ev, true)}
                              title="Open Email List & auto-generate AI greeting"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              AI Greeting
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add Custom Event Modal */}
      <Modal
        open={customOpen}
        onClose={() => setCustomOpen(false)}
        title="Add Custom Event / Trade Show"
        subtitle="Add industry trade shows (e.g. Interzum, ISPA Expo) or custom regional holidays."
        footer={
          <>
            <Button variant="outlined" onClick={() => setCustomOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="custom-event-form" variant="primary" loading={saving}>
              <Sparkles className="w-3.5 h-3.5" />
              Save Event
            </Button>
          </>
        }
      >
        <form id="custom-event-form" onSubmit={handleCreateCustom} className="space-y-3 text-xs">
          <div>
            <label className="font-bold text-ink block mb-1">Event Title *</label>
            <input
              required
              value={customForm.title}
              onChange={(e) => setCustomForm({ ...customForm, title: e.target.value })}
              placeholder="e.g. Interzum Cologne 2027"
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold text-ink block mb-1">Date *</label>
              <input
                type="date"
                required
                value={customForm.event_date}
                onChange={(e) => setCustomForm({ ...customForm, event_date: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Category</label>
              <select
                value={customForm.category}
                onChange={(e) => setCustomForm({ ...customForm, category: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2 bg-white"
              >
                <option value="TRADE_SHOW">Trade Show / Exhibition</option>
                <option value="GREETING">Key Greeting</option>
                <option value="INTERNATIONAL">International Day</option>
                <option value="OFFICE_CLOSED">Office Closed</option>
              </select>
            </div>
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Target Country</label>
            <SearchSelect
              value={customForm.country}
              onChange={(val) => setCustomForm({ ...customForm, country: val || 'GLOBAL' })}
              options={customCountryOptions}
              placeholder="Global (All Countries)"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">
              Suggested Email Subject <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              value={customForm.suggested_subject}
              onChange={(e) =>
                setCustomForm({ ...customForm, suggested_subject: e.target.value })
              }
              placeholder="e.g. Meet Earthfoam at Interzum Cologne!"
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Notes</label>
            <input
              value={customForm.notes}
              onChange={(e) => setCustomForm({ ...customForm, notes: e.target.value })}
              placeholder="Optional context for the sales team..."
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};
