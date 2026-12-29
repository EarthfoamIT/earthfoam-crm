import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Globe, Building2, TrendingUp, DollarSign, CalendarCheck } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Card, StatusChip } from '@/components/ui';
import { WorldMapCard } from '@/components/WorldMapCard';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatCloseMonth(monthKey: string): string {
  if (!monthKey || monthKey === 'NO_DATE') return 'No Close Date';
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  if (!y || idx < 0 || idx > 11) return monthKey;
  return `${MONTH_NAMES[idx]} ${y}`;
}

export const DashboardPage: React.FC = () => {
  const { division } = useAuth();
  const navigate = useNavigate();
  const [breakdownView, setBreakdownView] = useState<'region' | 'country'>('region');

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-summary', division],
    queryFn: async () => {
      const q = division ? `?division=${division}` : '';
      const res = await api.get(`/dashboard/summary${q}`);
      return res.data;
    },
  });

  const cs = data?.companyStats || {};
  const os = data?.oppStats || {};
  const byCloseMonth: any[] = data?.byCloseMonth || [];
  const maxMonthTotal = Math.max(1, ...byCloseMonth.map((m) => Number(m.total_usd || 0)));

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-extrabold text-ink">CRM Overview</h1>
        <p className="text-[11px] text-muted">
          Customers, prospects, and pipeline health across regions
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card bodyClassName="p-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-brand-bg text-brand-text flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase">Total Accounts</div>
              <div className="text-lg font-extrabold text-ink leading-tight">
                {isLoading ? '—' : Number(cs.total_companies || 0)}
              </div>
              <div className="text-[10px] text-muted">
                {cs.current_count || 0} Current · {cs.sample_count || 0} Sample ·{' '}
                {cs.potential_count || 0} Potential
              </div>
            </div>
          </div>
        </Card>

        <Card bodyClassName="p-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#E0F2FE] text-[#075985] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase">Open Opportunities</div>
              <div className="text-lg font-extrabold text-ink leading-tight">
                {isLoading ? '—' : Number(os.open_opps || 0)}
              </div>
              <div className="text-[10px] text-muted">Active deals in pipeline</div>
            </div>
          </div>
        </Card>

        <Card bodyClassName="p-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#DCFCE7] text-[#166534] flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase">Pipeline Value (USD)</div>
              <div className="text-lg font-extrabold text-ink leading-tight">
                ${Number(os.pipeline_usd || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-muted">Total open deal value</div>
            </div>
          </div>
        </Card>

        <Card bodyClassName="p-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#FEF3C7] text-[#92400E] flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase">Weighted Forecast</div>
              <div className="text-lg font-extrabold text-ink leading-tight">
                ${Math.round(Number(os.weighted_usd || 0)).toLocaleString()}
              </div>
              <div className="text-[10px] text-muted">Amount × Win %</div>
            </div>
          </div>
        </Card>
      </div>

      {/* Interactive Global Map */}
      <WorldMapCard
        byCountry={data?.byCountry || []}
        onSelectCountry={(country) =>
          navigate(`/companies?country=${encodeURIComponent(country)}`)
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Card
          title="Expected Wins by Close Month"
          subtitle="Open opportunities grouped by expected close date (USD)"
          headerAction={
            <div className="flex items-center gap-3 text-[10px] text-muted">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#FDE4DC] border border-[#EA805C]/40 inline-block" />
                Total Pipeline
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#EA805C] inline-block" />
                Weighted Win
              </span>
            </div>
          }
        >
          {byCloseMonth.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted">
              <CalendarCheck className="w-6 h-6 mx-auto mb-1.5 text-muted/60" />
              No open opportunities to forecast yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {byCloseMonth.map((row: any) => {
                const total = Number(row.total_usd || 0);
                const weighted = Math.round(Number(row.weighted_usd || 0));
                const totalPct = Math.min(100, Math.round((total / maxMonthTotal) * 100));
                const weightedPct = Math.min(100, Math.round((weighted / maxMonthTotal) * 100));
                return (
                  <button
                    key={row.month_key}
                    onClick={() => navigate('/opportunities')}
                    className="w-full p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-left transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-ink">
                          {formatCloseMonth(row.month_key)}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-white border border-border-subtle text-muted">
                          {row.deal_count} {Number(row.deal_count) === 1 ? 'deal' : 'deals'}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-extrabold text-ink">
                          ${total.toLocaleString()}
                        </span>
                        <span className="text-[10px] text-muted ml-2">
                          Weighted: ${weighted.toLocaleString()}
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
                        style={{ width: `${weightedPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card title="Pipeline by Stage" subtitle="Open opportunities normalized in USD">
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {(data?.byStage || []).map((st: any) => (
              <div
                key={st.stage_id}
                className="flex items-center justify-between p-2 rounded-xl bg-surface-subtle border border-border-subtle"
              >
                <div>
                  <div className="text-xs font-bold text-ink">{st.stage_name}</div>
                  <div className="text-[11px] text-muted">{st.deal_count} deal(s)</div>
                </div>
                <div className="text-xs font-extrabold text-ink">
                  ${Number(st.total_usd || 0).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Moved down: Accounts Breakdown with By Region / By Country toggle */}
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
        {breakdownView === 'region' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {(data?.byRegion || []).map((row: any) => (
              <button
                key={row.region}
                onClick={() => navigate(`/companies?region=${encodeURIComponent(row.region)}`)}
                className="p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-left flex items-center justify-between gap-2 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink truncate">{row.region}</div>
                  <div className="text-[11px] text-muted">
                    {row.company_count} accounts
                    {Number(row.open_opp_usd || 0) > 0
                      ? ` · $${Math.round(Number(row.open_opp_usd)).toLocaleString()} open`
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
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
            {(data?.byCountry || []).map((row: any) => (
              <button
                key={row.country}
                onClick={() => navigate(`/companies?country=${encodeURIComponent(row.country)}`)}
                className="p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-left flex items-center justify-between gap-2 transition-colors"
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
    </div>
  );
};
