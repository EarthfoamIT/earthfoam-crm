import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Globe, Building2, TrendingUp, DollarSign } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Card, StatusChip } from '@/components/ui';
import { WorldMapCard } from '@/components/WorldMapCard';

export const DashboardPage: React.FC = () => {
  const { division } = useAuth();
  const navigate = useNavigate();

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
        <Card title="Accounts by Country" subtitle="Click a country to view its accounts">
          <div className="divide-y divide-border-subtle max-h-64 overflow-y-auto">
            {(data?.byCountry || []).map((row: any) => (
              <button
                key={row.country}
                onClick={() => navigate(`/companies?country=${encodeURIComponent(row.country)}`)}
                className="w-full py-2 px-2 flex items-center justify-between hover:bg-surface-muted rounded-lg text-left"
              >
                <div>
                  <div className="text-xs font-bold text-ink">
                    {row.country}{' '}
                    <span className="text-[11px] font-normal text-muted">({row.alpha3 || '—'})</span>
                  </div>
                  <div className="text-[11px] text-muted">{row.region}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusChip label={`${row.current_count} Current`} tone="success" />
                  <StatusChip label={`${row.potential_count} Potential`} tone="brand" />
                </div>
              </button>
            ))}
          </div>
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
    </div>
  );
};
