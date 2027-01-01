import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, Modal, Skeleton, StatusChip } from '@/components/ui';
import { formatDate } from '@/lib/date';

interface PriorityAction {
  title: string;
  detail: string;
  urgency: 'HIGH' | 'MEDIUM' | 'LOW';
  company_id?: number | null;
  action_type?: 'EMAIL' | 'COMPANY' | 'TASK' | 'OPPORTUNITY';
}

interface DashboardAiBriefPayload {
  headline: string;
  highlights: string[];
  priority_actions: PriorityAction[];
  risks_or_alerts: string[];
}

interface DashboardAiBriefResponse {
  cached: boolean;
  mode: 'EXECUTIVE' | 'REP';
  generated_at: string | null;
  model: string | null;
  metrics: {
    unanswered_count?: number;
    silent_accounts_count?: number;
    overdue_tasks_count?: number;
    likely_count?: number;
    likely_usd?: number;
    unanswered_emails?: Array<{
      company_id: number;
      company_name: string;
      country?: string;
      customer_type?: string;
      subject?: string;
      hours_waiting?: number;
      sales_person_name?: string;
    }>;
    silent_accounts?: Array<{
      company_id: number;
      company_name: string;
      country?: string;
      customer_type?: string;
      days_silent?: number;
      sales_person_name?: string;
    }>;
    tasks?: Array<{
      id: number;
      subject?: string;
      due_at?: string;
      is_overdue?: number | boolean;
      company_id?: number;
      company_name?: string;
      opportunity_title?: string;
      assigned_to_name?: string;
    }>;
    priority_deals?: Array<{
      id: number;
      title?: string;
      company_id?: number;
      company_name?: string;
      amount_usd?: number;
      win_probability?: number;
      expected_close_date?: string;
      stage_name?: string;
      owner_name?: string;
    }>;
  } | null;
  brief: DashboardAiBriefPayload | null;
}

function urgencyTone(urgency: string): 'danger' | 'warning' | 'neutral' {
  switch (urgency) {
    case 'HIGH':
      return 'danger';
    case 'MEDIUM':
      return 'warning';
    default:
      return 'neutral';
  }
}

function formatTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const DashboardAiBrief: React.FC<{ division: number | null }> = ({ division }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<'unanswered' | 'silent' | 'tasks' | 'likely' | null>(
    null,
  );

  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
  const queryKey = ['dashboard-ai-brief', division, user?.id];

  const { data, isLoading } = useQuery<DashboardAiBriefResponse>({
    queryKey,
    queryFn: async () => {
      const q = division ? `?division=${division}` : '';
      const res = await api.get(`/dashboard/ai-brief${q}`);
      return res.data;
    },
  });

  const generateMutation = useMutation({
    mutationFn: async (refresh: boolean) => {
      setErrorMsg(null);
      const res = await api.post('/dashboard/ai-brief', { division, refresh });
      return res.data as DashboardAiBriefResponse;
    },
    onSuccess: (res) => {
      queryClient.setQueryData(queryKey, res);
      setCollapsed(false);
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Could not generate AI brief. Please try again.';
      setErrorMsg(Array.isArray(msg) ? msg.join(', ') : String(msg));
    },
  });

  const brief = data?.brief;
  const metrics = data?.metrics;

  const handleActionClick = (action: PriorityAction) => {
    const cid = action.company_id;
    switch (action.action_type) {
      case 'EMAIL':
        navigate(cid ? `/emails?companyId=${cid}` : '/emails');
        return;
      case 'TASK':
        navigate('/tasks');
        return;
      case 'OPPORTUNITY':
        navigate('/opportunities');
        return;
      default:
        navigate(cid ? `/companies?open=${cid}` : '/companies');
    }
  };

  return (
    <div className="space-y-3">
      {/* Always-visible $0 Needs Attention Today Row */}
      <Card bodyClassName="p-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-extrabold text-ink">
              {isAdmin ? 'Team Attention Today' : 'Your Attention Today'}
            </span>
            {isLoading && !metrics ? (
              <div className="flex items-center gap-2">
                <Skeleton className="h-6 w-32 rounded-full" />
                <Skeleton className="h-6 w-32 rounded-full" />
                <Skeleton className="h-6 w-28 rounded-full" />
              </div>
            ) : metrics ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setDrilldown('unanswered')}
                  title="Click to view unanswered customer emails (>48h)"
                  className="cursor-pointer hover:opacity-85 transition-opacity"
                >
                  <StatusChip
                    tone={Number(metrics.unanswered_count) > 0 ? 'danger' : 'neutral'}
                    label={`${Number(metrics.unanswered_count || 0)} Unanswered Emails`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setDrilldown('tasks')}
                  title="Click to view overdue follow-up tasks"
                  className="cursor-pointer hover:opacity-85 transition-opacity"
                >
                  <StatusChip
                    tone={Number(metrics.overdue_tasks_count) > 0 ? 'danger' : 'neutral'}
                    label={`${Number(metrics.overdue_tasks_count || 0)} Overdue Follow-Ups`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setDrilldown('silent')}
                  title="Click to view silent key accounts (45+ days)"
                  className="cursor-pointer hover:opacity-85 transition-opacity"
                >
                  <StatusChip
                    tone={Number(metrics.silent_accounts_count) > 0 ? 'warning' : 'neutral'}
                    label={`${Number(metrics.silent_accounts_count || 0)} Silent Key Accounts`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setDrilldown('likely')}
                  title="Click to view high-confidence deals (≥ 70%)"
                  className="cursor-pointer hover:opacity-85 transition-opacity"
                >
                  <StatusChip
                    tone="success"
                    label={`${Number(metrics.likely_count || 0)} Likely Wins ($${Number(
                      metrics.likely_usd || 0,
                    ).toLocaleString()})`}
                  />
                </button>
              </div>
            ) : null}
          </div>
          <span className="text-[11px] text-muted">Click any item to inspect</span>
        </div>
      </Card>

      <Card bodyClassName="p-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-xl bg-brand-bg text-brand-text flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xs font-extrabold text-ink">
                  {isAdmin ? 'AI Executive Brief' : 'AI Daily Action Plan'}
                </h2>
                {data?.generated_at && (
                  <span className="text-[11px] text-muted">
                    Updated {formatTime(data.generated_at)}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted truncate">
                {isAdmin
                  ? 'Pipeline health, likely wins, at-risk accounts & unanswered inquiries'
                  : 'Your top follow-ups, unanswered customers & deals to focus on today'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!brief ? (
              <Button
                size="sm"
                variant="primary"
                loading={generateMutation.isPending}
                disabled={isLoading}
                onClick={() => generateMutation.mutate(false)}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Generate Brief
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="outlined"
                  loading={generateMutation.isPending}
                  onClick={() => generateMutation.mutate(true)}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setCollapsed((v) => !v)}
                >
                  {collapsed ? 'Show' : 'Hide'}
                  {collapsed ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </Button>
              </>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="mt-2.5 rounded-lg bg-[#FEE2E2] text-[#991B1B] px-3 py-2 text-xs">
            {errorMsg}
          </div>
        )}

        {generateMutation.isPending && !brief && (
          <div className="mt-3 space-y-2">
            <Skeleton className="h-10 w-full rounded-xl" />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <Skeleton className="h-28 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
          </div>
        )}

        {brief && !collapsed && (
          <div className="mt-3 space-y-3">

          <div className="rounded-xl bg-brand-bg/50 border border-brand-text/15 px-3 py-2 text-xs font-semibold text-ink">
            {brief.headline}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted">
                Priority Actions
              </div>
              {brief.priority_actions.length === 0 ? (
                <div className="text-xs text-muted py-2">No urgent actions flagged today.</div>
              ) : (
                <div className="space-y-1.5">
                  {brief.priority_actions.map((action, idx) => (
                    <button
                      key={`pa-${idx}`}
                      type="button"
                      onClick={() => handleActionClick(action)}
                      className="w-full text-left p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle transition-colors flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusChip tone={urgencyTone(action.urgency)} label={action.urgency} />
                          <span className="text-xs font-bold text-ink">{action.title}</span>
                        </div>
                        <p className="text-[11px] text-muted leading-snug">{action.detail}</p>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-muted shrink-0 mt-0.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3">
              {brief.highlights.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-muted">
                    Key Highlights
                  </div>
                  <ul className="space-y-1 rounded-xl bg-surface-subtle border border-border-subtle p-2.5">
                    {brief.highlights.map((item, idx) => (
                      <li key={`hl-${idx}`} className="text-xs text-ink flex items-start gap-2">
                        <span className="text-brand-text font-bold mt-0.5">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {brief.risks_or_alerts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-[#991B1B] flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Risks & Alerts
                  </div>
                  <ul className="space-y-1 rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-2.5">
                    {brief.risks_or_alerts.map((risk, idx) => (
                      <li
                        key={`rk-${idx}`}
                        className="text-xs text-[#991B1B] flex items-start gap-2"
                      >
                        <span className="font-bold mt-0.5">•</span>
                        <span>{risk}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <Modal
        open={!!drilldown}
        onClose={() => setDrilldown(null)}
        maxWidth="lg"
        title={
          drilldown === 'unanswered'
            ? 'Unanswered Customer Emails'
            : drilldown === 'silent'
              ? 'Silent Key Accounts'
              : drilldown === 'tasks'
                ? 'Overdue & Due-Soon Tasks'
                : 'Likely Wins (≥ 70%)'
        }
        subtitle={
          drilldown === 'unanswered'
            ? 'Latest inbound customer email still awaiting a reply — click any row to open emails'
            : drilldown === 'silent'
              ? 'Current or Sample accounts with no recent email or activity — click to open company'
              : drilldown === 'tasks'
                ? 'Click any row to open Follow-Ups'
                : 'High-confidence open opportunities — click to open Pipeline'
        }
      >
        {drilldown === 'unanswered' && (
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {(metrics?.unanswered_emails || []).length === 0 ? (
              <div className="py-6 text-center text-xs text-muted">
                No unanswered customer emails right now.
              </div>
            ) : (
              (metrics?.unanswered_emails || []).map((item) => {
                const hrs = Number(item.hours_waiting || 0);
                const waitLabel =
                  hrs >= 48 ? `${Math.round(hrs / 24)}d waiting` : `${hrs}h waiting`;
                return (
                  <button
                    key={`unans-${item.company_id}`}
                    type="button"
                    onClick={() => {
                      setDrilldown(null);
                      navigate(`/emails?companyId=${item.company_id}`);
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle transition-colors flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-ink">{item.company_name}</span>
                        {item.country && (
                          <span className="text-[11px] text-muted">· {item.country}</span>
                        )}
                        <StatusChip tone="danger" label={waitLabel} />
                      </div>
                      <div className="text-[11px] text-body truncate">
                        {item.subject || '(No subject)'}
                      </div>
                      {item.sales_person_name && (
                        <div className="text-[10px] text-muted">
                          Rep: {item.sales_person_name}
                        </div>
                      )}
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-muted shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        )}

        {drilldown === 'silent' && (
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {(metrics?.silent_accounts || []).length === 0 ? (
              <div className="py-6 text-center text-xs text-muted">
                No silent key accounts flagged.
              </div>
            ) : (
              (metrics?.silent_accounts || []).map((item) => (
                <button
                  key={`silent-${item.company_id}`}
                  type="button"
                  onClick={() => {
                    setDrilldown(null);
                    navigate(`/companies?open=${item.company_id}`);
                  }}
                  className="w-full text-left p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle transition-colors flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-ink">{item.company_name}</span>
                      {item.country && (
                        <span className="text-[11px] text-muted">· {item.country}</span>
                      )}
                      {item.customer_type && (
                        <StatusChip tone="neutral" label={item.customer_type} />
                      )}
                      <StatusChip
                        tone="warning"
                        label={`${Number(item.days_silent || 0)} days silent`}
                      />
                    </div>
                    {item.sales_person_name && (
                      <div className="text-[10px] text-muted">
                        Rep: {item.sales_person_name}
                      </div>
                    )}
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-muted shrink-0" />
                </button>
              ))
            )}
          </div>
        )}

        {drilldown === 'tasks' && (
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {(() => {
              const allTasks = metrics?.tasks || [];
              const overdue = allTasks.filter((t) => Number(t.is_overdue) === 1);
              const list = overdue.length > 0 ? overdue : allTasks;
              if (list.length === 0) {
                return (
                  <div className="py-6 text-center text-xs text-muted">
                    No overdue tasks right now.
                  </div>
                );
              }
              return list.map((t) => (
                <button
                  key={`task-${t.id}`}
                  type="button"
                  onClick={() => {
                    setDrilldown(null);
                    navigate('/tasks');
                  }}
                  className="w-full text-left p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle transition-colors flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-ink">
                        {t.subject || 'Follow-up task'}
                      </span>
                      {Number(t.is_overdue) === 1 && <StatusChip tone="danger" label="Overdue" />}
                    </div>
                    <div className="text-[11px] text-muted truncate">
                      {[
                        t.company_name,
                        t.opportunity_title,
                        t.due_at ? `Due ${formatDate(t.due_at)}` : null,
                        t.assigned_to_name ? `Assigned: ${t.assigned_to_name}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-muted shrink-0" />
                </button>
              ));
            })()}
          </div>
        )}

        {drilldown === 'likely' && (
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {(() => {
              const likelyDeals = (metrics?.priority_deals || []).filter(
                (d) => Number(d.win_probability || 0) >= 70,
              );
              if (likelyDeals.length === 0) {
                return (
                  <div className="py-6 text-center text-xs text-muted">
                    No deals with ≥ 70% win probability.
                  </div>
                );
              }
              return likelyDeals.map((d) => (
                <button
                  key={`deal-${d.id}`}
                  type="button"
                  onClick={() => {
                    setDrilldown(null);
                    navigate('/opportunities');
                  }}
                  className="w-full text-left p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle transition-colors flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-ink">{d.title}</span>
                      <StatusChip
                        tone="success"
                        label={`${Number(d.win_probability || 0)}% win`}
                      />
                    </div>
                    <div className="text-[11px] text-muted truncate">
                      {[
                        d.company_name,
                        `$${Number(d.amount_usd || 0).toLocaleString()}`,
                        d.stage_name,
                        d.expected_close_date
                          ? `Close: ${formatDate(d.expected_close_date)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-muted shrink-0" />
                </button>
              ));
            })()}
          </div>
        )}
      </Modal>
    </Card>
    </div>
  );
};
