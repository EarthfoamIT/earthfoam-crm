import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Globe, Building2, TrendingUp, DollarSign, CalendarCheck, CalendarDays, ArrowUpRight, Mail } from 'lucide-react';
import api from '@/lib/api';
import { formatDate } from '@/lib/date';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import { Button, Card, Modal, Skeleton, StatusChip } from '@/components/ui';
import { WorldMapCard } from '@/components/WorldMapCard';
import { SriLankaMapCard, type SriLankaMapLevel } from '@/components/SriLankaMapCard';
import { DashboardAiBrief } from '@/components/DashboardAiBrief';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatCompactUsd(amount: number): string {
  const n = Number(amount || 0);
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  if (n >= 10_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n).toLocaleString()}`;
}

function formatCloseMonth(monthKey: string): string {
  if (!monthKey || monthKey === 'NO_DATE') return 'No Close Date';
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  if (!y || idx < 0 || idx > 11) return monthKey;
  return `${MONTH_NAMES[idx]} ${y}`;
}

export const DashboardPage: React.FC = () => {
  const { division, user } = useAuth();
  const canViewCampaigns = canAccess(user, 'campaigns', 'VIEW');
  const navigate = useNavigate();
  const [breakdownView, setBreakdownView] = useState<'region' | 'country'>('region');
  const [slLevel, setSlLevel] = useState<SriLankaMapLevel>('district');
  const [selectedMonth, setSelectedMonth] = useState<any | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-summary', division],
    queryFn: async () => {
      const q = division ? `?division=${division}` : '';
      const res = await api.get(`/dashboard/summary${q}`);
      return res.data;
    },
  });

  const { data: monthDeals = [], isLoading: loadingMonthDeals } = useQuery({
    queryKey: ['dashboard-close-month-deals', selectedMonth?.month_key, division],
    enabled: !!selectedMonth,
    queryFn: async () => {
      const params = new URLSearchParams({ month: selectedMonth.month_key });
      if (division) params.set('division', String(division));
      const res = await api.get(`/dashboard/close-month-deals?${params.toString()}`);
      return res.data;
    },
  });

  const { data: eventsData, isLoading: eventsLoading } = useQuery({
    queryKey: ['dashboard-upcoming-events', division],
    queryFn: async () => {
      const p = new URLSearchParams({ days: '30' });
      if (division) p.set('division', String(division));
      return (await api.get(`/events?${p.toString()}`)).data;
    },
  });

  const upcomingEvents: any[] = (eventsData?.events || []).slice(0, 9);
  const cs = data?.companyStats || {};
  const os = data?.oppStats || {};
  const rawCloseMonth: any[] = data?.byCloseMonth || [];
  const noDateBucket = rawCloseMonth.find((m) => m.month_key === 'NO_DATE') || null;
  const byCloseMonth = rawCloseMonth.filter((m) => m.month_key !== 'NO_DATE');
  const maxMonthTotal = Math.max(1, ...byCloseMonth.map((m) => Number(m.total_usd || 0)));
  const byStage: any[] = data?.byStage || [];
  const maxStageTotal = Math.max(1, ...byStage.map((s) => Number(s.total_usd || 0)));
  const repWorkload: any[] = data?.repWorkload || [];
  const byCity: any[] = data?.byCity || [];
  const byDistrict: any[] = data?.byDistrict || [];
  const byProvince: any[] = data?.byProvince || [];
  const isRetail = division === 7 || (user?.role !== 'SUPER_ADMIN' && user?.erp_company_id === 7);

  const divisionLabel =
    division === 7 ? 'Retail Division' : division === 3 ? 'Export Division' : 'All Divisions';
  const todayLabel = new Date().toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">CRM Overview</h1>
          <p className="text-xs text-muted">
            {divisionLabel} · {todayLabel} — Customers, prospects &amp; pipeline health
          </p>
        </div>
      </div>

      {/* Always-visible Needs Attention Today + Optional AI Brief */}
      <DashboardAiBrief division={division} />

      {/* Clickable KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => navigate('/companies')}
          className="text-left group cursor-pointer"
        >
          <Card bodyClassName="p-3 group-hover:border-brand transition-colors">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-brand-bg text-brand-text flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-muted uppercase">Total Accounts</div>
                {isLoading ? (
                  <div className="space-y-1.5 mt-1">
                    <Skeleton className="h-5 w-16" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                ) : (
                  <>
                    <div className="text-lg font-extrabold text-ink leading-tight">
                      {Number(cs.total_companies || 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-muted">
                      {cs.current_count || 0} Cur · {cs.sample_count || 0} Sam ·{' '}
                      {cs.potential_count || 0} Pot
                    </div>
                  </>
                )}
              </div>
            </div>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => navigate('/opportunities')}
          className="text-left group cursor-pointer"
        >
          <Card bodyClassName="p-3 group-hover:border-brand transition-colors">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-[#E0F2FE] text-[#075985] flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-muted uppercase">Open Opportunities</div>
                {isLoading ? (
                  <div className="space-y-1.5 mt-1">
                    <Skeleton className="h-5 w-12" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                ) : (
                  <>
                    <div className="text-lg font-extrabold text-ink leading-tight">
                      {Number(os.open_opps || 0)}
                    </div>
                    <div className="text-xs text-muted">Active deals in pipeline</div>
                  </>
                )}
              </div>
            </div>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => navigate('/opportunities')}
          title={`Exact total: $${Number(os.pipeline_usd || 0).toLocaleString()}`}
          className="text-left group cursor-pointer"
        >
          <Card bodyClassName="p-3 group-hover:border-brand transition-colors">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-[#DCFCE7] text-[#166534] flex items-center justify-center shrink-0">
                <DollarSign className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-muted uppercase">Pipeline Value (USD)</div>
                {isLoading ? (
                  <div className="space-y-1.5 mt-1">
                    <Skeleton className="h-5 w-24" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                ) : (
                  <>
                    <div className="text-lg font-extrabold text-ink leading-tight">
                      {formatCompactUsd(Number(os.pipeline_usd || 0))}
                    </div>
                    <div className="text-xs text-muted">Total open deal value</div>
                  </>
                )}
              </div>
            </div>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => navigate('/opportunities?minProb=70')}
          title={`Exact total: $${Number(os.likely_usd || 0).toLocaleString()}`}
          className="text-left group cursor-pointer"
        >
          <Card bodyClassName="p-3 group-hover:border-brand transition-colors">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-[#FEF3C7] text-[#92400E] flex items-center justify-center shrink-0">
                <CalendarCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-muted uppercase">
                  Likely to Win (≥ 70%)
                </div>
                {isLoading ? (
                  <div className="space-y-1.5 mt-1">
                    <Skeleton className="h-5 w-20" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                ) : (
                  <>
                    <div className="text-lg font-extrabold text-ink leading-tight">
                      {formatCompactUsd(Number(os.likely_usd || 0))}
                    </div>
                    <div className="text-xs text-muted">
                      {Number(os.likely_count || 0)} high-confidence{' '}
                      {Number(os.likely_count || 0) === 1 ? 'deal' : 'deals'}
                    </div>
                  </>
                )}
              </div>
            </div>
          </Card>
        </button>
      </div>

      {/* Manager / Admin Rep Workload Overview */}
      {repWorkload.length > 0 ? (
        <Card
          title="Rep Workload"
          subtitle="Open pipeline, overdue follow-ups & unanswered customer emails by rep"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-subtle text-[11px] font-bold uppercase text-muted">
                  <th className="py-2 pr-3">Rep</th>
                  <th className="py-2 px-2 text-right">Open Deals</th>
                  <th className="py-2 px-2 text-right">Pipeline (USD)</th>
                  <th className="py-2 px-2 text-right">Overdue Tasks</th>
                  <th className="py-2 pl-2 text-right">Unanswered Emails</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {repWorkload.map((r: any) => (
                  <tr key={r.user_id} className="hover:bg-surface-subtle">
                    <td className="py-2 pr-3 font-bold text-ink">{r.full_name}</td>
                    <td className="py-2 px-2 text-right text-body">{Number(r.open_deals || 0)}</td>
                    <td
                      className="py-2 px-2 text-right font-bold text-ink"
                      title={`$${Number(r.open_usd || 0).toLocaleString()}`}
                    >
                      {formatCompactUsd(Number(r.open_usd || 0))}
                    </td>
                    <td className="py-2 px-2 text-right">
                      {Number(r.overdue_tasks || 0) > 0 ? (
                        <button
                          type="button"
                          onClick={() => navigate('/tasks')}
                          className="inline-flex px-2 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] font-bold hover:opacity-85"
                        >
                          {r.overdue_tasks}
                        </button>
                      ) : (
                        <span className="text-muted">0</span>
                      )}
                    </td>
                    <td className="py-2 pl-2 text-right">
                      {Number(r.unanswered_emails || 0) > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/emails?ownerRepId=${r.user_id}&unanswered=1&minAgeHours=48&windowDays=30`,
                            )
                          }
                          className="inline-flex px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] font-bold hover:opacity-85"
                        >
                          {r.unanswered_emails}
                        </button>
                      ) : (
                        <span className="text-muted">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Card
          title="Expected Wins by Close Month"
          subtitle="Click a month to inspect deals & win probability (USD)"
          headerAction={
            <div className="flex items-center gap-3 text-[10px] text-muted">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#FDE4DC] border border-[#EA805C]/40 inline-block" />
                Total Pipeline
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#EA805C] inline-block" />
                Likely to Win (≥ 70%)
              </span>
            </div>
          }
        >
          {isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={`sk-month-${i}`}
                  className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Skeleton className="h-3.5 w-16" />
                      <Skeleton className="h-3.5 w-12 rounded-full" />
                    </div>
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                  <Skeleton className="h-2 w-full rounded-full" />
                </div>
              ))}
            </div>
          ) : byCloseMonth.length === 0 && !noDateBucket ? (
            <div className="py-8 text-center text-xs text-muted space-y-2">
              <CalendarCheck className="w-6 h-6 mx-auto text-muted/60" />
              <div>No open opportunities to forecast yet.</div>
              <Button variant="outlined" size="sm" onClick={() => navigate('/opportunities')}>
                View Pipeline
              </Button>
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {noDateBucket ? (
                <button
                  type="button"
                  onClick={() => setSelectedMonth(noDateBucket)}
                  className="w-full p-2.5 rounded-xl bg-[#FFFBEB] hover:bg-[#FEF3C7]/70 border border-[#F59E0B]/40 text-left flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="text-xs font-bold text-[#92400E]">
                    {noDateBucket.deal_count} deal(s) have no close date
                  </div>
                  <span className="text-xs font-extrabold text-[#92400E] shrink-0">
                    Review &amp; fix →
                  </span>
                </button>
              ) : null}
              {byCloseMonth.map((row: any) => {
                const total = Number(row.total_usd || 0);
                const likely = Number(row.likely_usd || 0);
                const avgWin = Number(row.avg_win_pct || 0);
                const totalPct = Math.min(100, Math.round((total / maxMonthTotal) * 100));
                const likelyPct = Math.min(100, Math.round((likely / maxMonthTotal) * 100));
                const avgTone =
                  avgWin >= 70
                    ? 'bg-[#DCFCE7] text-[#166534]'
                    : avgWin >= 40
                      ? 'bg-[#FEF3C7] text-[#92400E]'
                      : 'bg-white border border-border-subtle text-muted';
                return (
                  <button
                    key={row.month_key}
                    onClick={() => setSelectedMonth(row)}
                    className="w-full p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-left transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-ink">
                          {formatCloseMonth(row.month_key)}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-white border border-border-subtle text-muted">
                          {row.deal_count} {Number(row.deal_count) === 1 ? 'deal' : 'deals'}
                        </span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${avgTone}`}>
                          Avg Win: {avgWin}%
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-extrabold text-ink">
                          ${total.toLocaleString()}
                        </span>
                        <span
                          className={`text-[10px] ml-2 font-semibold ${
                            likely > 0 ? 'text-brand-text' : 'text-muted'
                          }`}
                        >
                          Likely: ${likely.toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="relative h-2 w-full rounded-full bg-white border border-border-subtle overflow-hidden">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-[#FDE4DC]"
                        style={{ width: `${totalPct}%` }}
                      />
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-[#EA805C]"
                        style={{ width: `${likelyPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card title="Pipeline by Stage" subtitle="Click any stage to filter opportunities">
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={`sk-stage-${i}`}
                  className="flex items-center justify-between p-2 rounded-xl bg-surface-subtle border border-border-subtle"
                >
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-2.5 w-14" />
                  </div>
                  <Skeleton className="h-3.5 w-16" />
                </div>
              ))
            ) : (
              byStage.map((st: any) => {
                const stUsd = Number(st.total_usd || 0);
                const pct = stUsd > 0 ? Math.max(4, Math.min(100, Math.round((stUsd / maxStageTotal) * 100))) : 0;
                return (
                  <button
                    key={st.stage_id}
                    type="button"
                    onClick={() => navigate(`/opportunities?stageId=${st.stage_id}`)}
                    className="w-full text-left p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-bold text-ink truncate">{st.stage_name}</span>
                        <span className="text-[11px] text-muted shrink-0">
                          {st.deal_count} deal(s)
                        </span>
                      </div>
                      <span
                        className="text-xs font-extrabold text-ink shrink-0"
                        title={`$${stUsd.toLocaleString()}`}
                      >
                        {formatCompactUsd(stUsd)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white border border-border-subtle overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand-solid"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Upcoming Customer Events (Next 30 Days) */}
      <Card
        title="Upcoming Customer Events (Next 30 Days)"
        subtitle="Key holidays, international days & trade shows across your customer countries"
        headerAction={
          <Button variant="outlined" size="sm" onClick={() => navigate('/events')}>
            <CalendarDays className="w-3.5 h-3.5" />
            View All Events
          </Button>
        }
      >
        {eventsLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={`sk-ev-${i}`}
                className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <Skeleton className="w-10 h-10 rounded-lg shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-2.5 w-24" />
                  </div>
                </div>
                <Skeleton className="h-6 w-14 rounded-full shrink-0" />
              </div>
            ))}
          </div>
        ) : upcomingEvents.length === 0 ? (
          <div className="py-4 text-center text-xs text-muted">
            No key greeting events in the next 30 days.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {upcomingEvents.map((ev: any) => {
              const cList: string[] = Array.isArray(ev?.countries) && ev.countries.length > 0
                ? ev.countries
                : String(ev?.country || 'GLOBAL').split(',').map((s) => s.trim()).filter(Boolean);
              const countryText =
                cList[0] === 'GLOBAL'
                  ? 'Global'
                  : cList.length <= 2
                    ? cList.join(', ')
                    : `${cList.slice(0, 2).join(', ')} +${cList.length - 2}`;
              const [, mStr, dStr] = String(ev.event_date || '').split('-');
              const monthShort = MONTH_NAMES[Number(mStr) - 1]?.toUpperCase() || mStr;
              const isIntl = ev.category === 'INTERNATIONAL';
              return (
                <div
                  key={ev.event_key}
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 ${
                    isIntl
                      ? 'bg-[#F0F9FF] border-[#0284C7]/35'
                      : 'bg-surface-subtle border-border-subtle'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-lg border flex flex-col items-center justify-center shrink-0 ${
                        isIntl
                          ? 'bg-[#E0F2FE] border-[#0284C7]/25'
                          : 'bg-white border-border-subtle'
                      }`}
                    >
                      <span
                        className={`text-[9px] font-extrabold tracking-wider uppercase leading-none ${
                          isIntl ? 'text-[#075985]' : 'text-brand-text'
                        }`}
                      >
                        {monthShort}
                      </span>
                      <span className="text-xs font-extrabold text-ink leading-tight">
                        {dStr}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-ink truncate">{ev.title}</span>
                        {isIntl ? <StatusChip label="Global Campaign" tone="info" /> : null}
                        <StatusChip
                          label={ev.days_until <= 0 ? 'Today' : `In ${ev.days_until}d`}
                          tone={ev.days_until <= 7 ? 'brand' : 'neutral'}
                        />
                      </div>
                      <div className="text-[11px] text-muted truncate mt-0.5" title={cList.join(', ')}>
                        {formatDate(ev.event_date)} · {countryText} · {ev.account_count} account(s)
                      </div>
                    </div>
                  </div>
                  {canViewCampaigns ? (
                    <button
                      type="button"
                      onClick={() => {
                        const p = new URLSearchParams();
                        const nonGlobal = cList.filter((c) => c && c !== 'GLOBAL');
                        if (nonGlobal.length > 0) p.set('country', nonGlobal.join(','));
                        if (ev.title) p.set('event', ev.title);
                        if (ev.suggested_subject) p.set('subject', ev.suggested_subject);
                        navigate(`/campaigns?${p.toString()}`);
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-brand-soft text-brand-text text-[11px] font-semibold hover:opacity-90"
                      title="Prepare Greeting Email"
                    >
                      <Mail className="w-3 h-3" />
                      Wish
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Side-by-side Interactive Map (Sri Lanka for Retail, Global for Export/All) & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <div className="lg:col-span-7">
          {isRetail ? (
            <SriLankaMapCard
              level={slLevel}
              onLevelChange={setSlLevel}
              byProvince={byProvince}
              byDistrict={byDistrict}
              byCity={byCity}
              totalSriLanka={Number(cs.total_companies || 0)}
              onSelectProvince={(prov) =>
                navigate(`/companies?province=${encodeURIComponent(prov)}`)
              }
              onSelectDistrict={(dist) =>
                navigate(`/companies?district=${encodeURIComponent(dist)}`)
              }
              onSelectCity={(city) =>
                navigate(`/companies?city=${encodeURIComponent(city)}`)
              }
            />
          ) : (
            <WorldMapCard
              byCountry={data?.byCountry || []}
              onSelectCountry={(country) =>
                navigate(`/companies?country=${encodeURIComponent(country)}`)
              }
            />
          )}
        </div>
        <div className="lg:col-span-5">
          {isRetail ? (
            <Card
              title={`Accounts by ${
                slLevel === 'province'
                  ? 'Province'
                  : slLevel === 'district'
                    ? 'District'
                    : 'City'
              } (Sri Lanka)`}
              subtitle={`Click any ${slLevel} to view matching retail accounts`}
              headerAction={
                <div className="inline-flex rounded-lg bg-surface-subtle p-0.5 border border-border-subtle">
                  {(['province', 'district', 'city'] as SriLankaMapLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setSlLevel(lvl)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold capitalize transition-colors ${
                        slLevel === lvl
                          ? 'bg-white text-ink shadow-sm'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              }
            >
              {isLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div
                      key={`sk-city-${i}`}
                      className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle flex items-center justify-between gap-2"
                    >
                      <Skeleton className="h-3.5 w-28" />
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </div>
                  ))}
                </div>
              ) : (() => {
                const rows =
                  slLevel === 'province'
                    ? byProvince
                    : slLevel === 'district'
                      ? byDistrict
                      : byCity;
                if (rows.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-muted">
                      No {slLevel} data recorded yet.
                    </div>
                  );
                }
                return (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {rows.map((row: any) => {
                      const label =
                        slLevel === 'province'
                          ? row.province
                          : slLevel === 'district'
                            ? row.district
                            : row.city;
                      const sub =
                        slLevel === 'district' && row.province
                          ? `${row.province} Province`
                          : slLevel === 'city' && row.district
                            ? `${row.district}${row.province ? ` · ${row.province}` : ''}`
                            : null;
                      return (
                        <button
                          key={label}
                          onClick={() =>
                            navigate(
                              `/companies?${
                                slLevel === 'province'
                                  ? 'province'
                                  : slLevel === 'district'
                                    ? 'district'
                                    : 'city'
                              }=${encodeURIComponent(label)}`,
                            )
                          }
                          className="w-full p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-left flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-ink truncate">{label}</div>
                            <div className="text-[11px] text-muted truncate">
                              {sub ? `${sub} · ` : ''}
                              {row.company_count} accounts
                              {Number(row.open_opp_usd || 0) > 0
                                ? ` · ${formatCompactUsd(Number(row.open_opp_usd))} open`
                                : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <StatusChip label={`${row.current_count} Cur`} tone="success" />
                            <StatusChip label={`${row.potential_count} Pot`} tone="brand" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </Card>
          ) : (
          <Card
            title={breakdownView === 'region' ? 'Accounts by Region' : 'Accounts by Country'}
            subtitle={
              breakdownView === 'region'
                ? 'Click a region to filter accounts'
                : 'Click a country to view its accounts'
            }
            headerAction={
              <div className="inline-flex rounded-lg bg-surface-subtle p-0.5 border border-border-subtle">
                <button
                  type="button"
                  onClick={() => setBreakdownView('region')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    breakdownView === 'region'
                      ? 'bg-white text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  By Region
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownView('country')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    breakdownView === 'country'
                      ? 'bg-white text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  By Country
                </button>
              </div>
            }
          >
            {isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={`sk-region-${i}`}
                    className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle flex items-center justify-between gap-2"
                  >
                    <div className="space-y-1.5">
                      <Skeleton className="h-3.5 w-28" />
                      <Skeleton className="h-2.5 w-20" />
                    </div>
                    <div className="flex items-center gap-1">
                      <Skeleton className="h-5 w-12 rounded-full" />
                      <Skeleton className="h-5 w-12 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : breakdownView === 'region' ? (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {(data?.byRegion || []).map((row: any) => (
                  <button
                    key={row.region}
                    onClick={() => navigate(`/companies?region=${encodeURIComponent(row.region)}`)}
                    className="w-full p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-left flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink truncate">{row.region}</div>
                      <div className="text-[11px] text-muted">
                        {row.company_count} accounts
                        {Number(row.open_opp_usd || 0) > 0
                          ? ` · ${formatCompactUsd(Number(row.open_opp_usd))} open`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <StatusChip label={`${row.current_count} Cur`} tone="success" />
                      <StatusChip label={`${row.potential_count} Pot`} tone="brand" />
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {(data?.byCountry || []).map((row: any) => (
                  <button
                    key={row.country}
                    onClick={() => navigate(`/companies?country=${encodeURIComponent(row.country)}`)}
                    className="w-full p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-left flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink truncate">
                        {row.country}{' '}
                        <span className="text-[11px] font-normal text-muted">
                          ({row.alpha3 || '—'})
                        </span>
                      </div>
                      <div className="text-[11px] text-muted truncate">{row.region}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <StatusChip label={`${row.current_count} Cur`} tone="success" />
                      <StatusChip label={`${row.potential_count} Pot`} tone="brand" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
          )}
        </div>
      </div>

      {/* Monthly Deal Breakdown Modal */}
      <Modal
        open={!!selectedMonth}
        onClose={() => setSelectedMonth(null)}
        title={
          selectedMonth
            ? `${formatCloseMonth(selectedMonth.month_key)} — Closing Deals`
            : 'Closing Deals'
        }
        subtitle={
          selectedMonth
            ? `${selectedMonth.deal_count} open deal(s) · Total $${Number(
                selectedMonth.total_usd || 0,
              ).toLocaleString()} · Likely to Win (≥70%): $${Number(
                selectedMonth.likely_usd || 0,
              ).toLocaleString()} · Avg Win: ${Number(selectedMonth.avg_win_pct || 0)}%`
            : undefined
        }
        maxWidth="lg"
        footer={
          <>
            <Button variant="outlined" size="sm" onClick={() => setSelectedMonth(null)}>
              Close
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setSelectedMonth(null);
                navigate('/opportunities');
              }}
            >
              Open Pipeline <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </>
        }
      >
        {loadingMonthDeals ? (
          <div className="space-y-2 py-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={`sk-deal-${i}`}
                className="flex items-center justify-between gap-3 py-2 border-b border-border-subtle"
              >
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3.5 w-44" />
                  <Skeleton className="h-2.5 w-28" />
                </div>
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-3.5 w-16" />
              </div>
            ))}
          </div>
        ) : monthDeals.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted">
            No open deals found for this month.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-subtle text-[10px] font-bold uppercase text-muted">
                  <th className="py-2 pr-3">Opportunity / Company</th>
                  <th className="py-2 px-2">Stage</th>
                  <th className="py-2 px-2">Close Date</th>
                  <th className="py-2 px-2 text-right">Amount (USD)</th>
                  <th className="py-2 pl-2 text-right">Win %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {monthDeals.map((d: any) => {
                  const pct = Number(d.win_probability || 0);
                  const tone = pct >= 70 ? 'success' : pct >= 40 ? 'warning' : 'neutral';
                  return (
                    <tr
                      key={d.id}
                      onClick={() => {
                        setSelectedMonth(null);
                        navigate(`/opportunities?open=${d.id}`);
                      }}
                      className="hover:bg-surface-muted cursor-pointer transition-colors"
                    >
                      <td className="py-2 pr-3">
                        <div className="font-bold text-ink">{d.title}</div>
                        <div className="text-[11px] text-muted">
                          {d.company_name || '—'}
                          {d.country ? ` · ${d.country}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <StatusChip label={d.stage_name || '—'} tone="neutral" />
                      </td>
                      <td className="py-2 px-2 text-[11px] text-muted whitespace-nowrap">
                        {formatDate(d.expected_close_date)}
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-ink whitespace-nowrap">
                        ${Number(d.amount_usd || 0).toLocaleString()}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <StatusChip label={`${pct}%`} tone={tone} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
};
