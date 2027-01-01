import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarDays,
  Check,
  CheckSquare,
  Compass,
  Copy,
  Inbox,
  Kanban,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button, StatusChip } from '@/components/ui';

interface CopilotKpi {
  label: string;
  value: string;
  sub?: string | null;
  tone?: 'brand' | 'success' | 'warning' | 'danger' | 'neutral';
}

interface CopilotChartItem {
  label: string;
  value: number;
  display_value: string;
  sub?: string | null;
  route?: string | null;
}

interface CopilotChart {
  title: string;
  items: CopilotChartItem[];
}

interface CopilotCallout {
  title: string;
  text: string;
  tone: 'info' | 'warning' | 'success';
}

interface CopilotRecord {
  type: 'COMPANY' | 'OPPORTUNITY' | 'EMAIL' | 'TASK' | 'EVENT' | 'PAGE';
  id: number | null;
  company_id: number | null;
  title: string;
  subtitle: string;
  badge?: string | null;
  route: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  headline?: string;
  kpis?: CopilotKpi[];
  chart?: CopilotChart | null;
  bullets?: string[];
  callout?: CopilotCallout | null;
  records?: CopilotRecord[];
  follow_ups?: string[];
  error?: boolean;
}

const ADMIN_STARTERS = [
  'Which customers have unanswered emails?',
  'Show open deals with >= 70% win probability',
  'Which current customers have been silent for 45+ days?',
  'Summarize pipeline health by region',
  'How do I connect Gmail or generate a greeting card?',
];

const REP_STARTERS = [
  'Which of my customers have unanswered emails?',
  'What are my overdue or upcoming tasks?',
  'Show my open deals closing soon',
  'Which of my accounts have been silent for 30+ days?',
  'How do I connect Gmail or generate a greeting card?',
];

function recordIcon(type: CopilotRecord['type']) {
  switch (type) {
    case 'EMAIL':
      return <Inbox className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    case 'OPPORTUNITY':
      return <Kanban className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    case 'TASK':
      return <CheckSquare className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    case 'EVENT':
      return <CalendarDays className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    case 'PAGE':
      return <Compass className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    default:
      return <Building2 className="w-3.5 h-3.5 text-brand-text shrink-0" />;
  }
}

function kpiToneClasses(tone?: string) {
  switch (tone) {
    case 'brand':
      return 'bg-brand-bg/50 border-brand/25 text-brand-text';
    case 'success':
      return 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]';
    case 'warning':
      return 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]';
    case 'danger':
      return 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]';
    default:
      return 'bg-white border-border-subtle text-ink';
  }
}

function calloutToneClasses(tone?: string) {
  switch (tone) {
    case 'warning':
      return 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]';
    case 'success':
      return 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]';
    default:
      return 'bg-[#F0F9FF] border-[#BAE6FD] text-[#075985]';
  }
}

export const AskCrmCopilot: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { user, division } = useAuth();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
  const starters = isAdmin ? ADMIN_STARTERS : REP_STARTERS;

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (!open) return null;

  const copyMessageSummary = async (m: ChatMessage) => {
    const lines: string[] = [];
    if (m.headline || m.text) lines.push(m.headline || m.text);
    if (m.kpis && m.kpis.length > 0) {
      lines.push('');
      lines.push(m.kpis.map((k) => `${k.label}: ${k.value}${k.sub ? ` (${k.sub})` : ''}`).join(' | '));
    }
    if (m.chart && m.chart.items.length > 0) {
      lines.push('');
      lines.push(m.chart.title);
      m.chart.items.forEach((i) =>
        lines.push(`- ${i.label}: ${i.display_value}${i.sub ? ` (${i.sub})` : ''}`),
      );
    }
    if (m.bullets && m.bullets.length > 0) {
      lines.push('');
      m.bullets.forEach((b) => lines.push(`• ${b}`));
    }
    if (m.callout) {
      lines.push('');
      lines.push(`${m.callout.title}: ${m.callout.text}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n').trim());
      setCopiedId(m.id);
      setTimeout(() => setCopiedId((curr) => (curr === m.id ? null : curr)), 1800);
    } catch {
      // ignore clipboard failures
    }
  };

  const submitQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
    };

    const historyPayload = messages.slice(-4).map((m) => ({
      role: m.role,
      text: m.headline || m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.post('/copilot/ask', {
        question,
        division,
        history: historyPayload,
      });
      const data = res.data || {};
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.answer || data.headline || 'Here is what I found.',
        headline: data.headline || data.answer,
        kpis: Array.isArray(data.kpis) ? data.kpis : [],
        chart: data.chart || null,
        bullets: Array.isArray(data.bullets) ? data.bullets : [],
        callout: data.callout || null,
        records: Array.isArray(data.records) ? data.records : [],
        follow_ups: Array.isArray(data.follow_ups) ? data.follow_ups : [],
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      const errText =
        err?.response?.data?.message || err?.message || 'Could not reach CRM Copilot.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: Array.isArray(errText) ? errText.join(', ') : String(errText),
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />

      <div className="relative z-10 w-full max-w-xl bg-white h-full shadow-2xl border-l border-border-subtle flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-xl bg-brand-bg text-brand-text flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-ink truncate">Ask Earthfoam CRM</h2>
              <p className="text-[11px] text-muted truncate">
                Executive insights, breakdowns & direct drilldowns
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface-muted transition-colors"
                title="Clear chat"
                aria-label="Clear chat"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface-muted transition-colors"
              aria-label="Close Copilot"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 ? (
            <div className="space-y-3 py-4">
              <div className="rounded-xl bg-brand-bg/40 border border-brand/20 p-3 space-y-1">
                <div className="text-xs font-bold text-ink">Try asking a question</div>
                <p className="text-[11px] text-muted">
                  Copilot respects your team & country visibility and renders KPIs, charts, and clickable records.
                </p>
              </div>
              <div className="space-y-1.5">
                {starters.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submitQuestion(s)}
                    className="w-full text-left px-3 py-2 rounded-xl bg-surface-subtle hover:bg-surface-muted border border-border-subtle text-xs font-semibold text-ink transition-colors flex items-center justify-between gap-2"
                  >
                    <span>{s}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-muted shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-brand-solid text-white px-3.5 py-2 text-xs font-medium shadow-sm">
                    {m.text}
                  </div>
                </div>
              ) : (
                <div key={m.id} className="space-y-2">
                  <div
                    className={`rounded-2xl rounded-bl-sm p-3.5 text-xs border space-y-3 ${
                      m.error
                        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                        : 'bg-surface-subtle border-border-subtle text-ink'
                    }`}
                  >
                    {/* Headline + Copy button */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-ink leading-snug">
                        {m.headline || m.text}
                      </div>
                      {!m.error && (
                        <button
                          type="button"
                          onClick={() => copyMessageSummary(m)}
                          title="Copy summary"
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-border-subtle text-[10px] font-semibold text-muted hover:text-ink transition-colors"
                        >
                          {copiedId === m.id ? (
                            <>
                              <Check className="w-3 h-3 text-[#166534]" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* KPI Strip */}
                    {m.kpis && m.kpis.length > 0 && (
                      <div
                        className={`grid gap-2 ${
                          m.kpis.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                        }`}
                      >
                        {m.kpis.map((k, idx) => (
                          <div
                            key={`${m.id}-kpi-${idx}`}
                            className={`rounded-xl border px-2.5 py-2 ${kpiToneClasses(k.tone)}`}
                          >
                            <div className="text-[10px] font-bold uppercase tracking-wider opacity-75 truncate">
                              {k.label}
                            </div>
                            <div className="text-sm font-extrabold leading-tight mt-0.5 truncate">
                              {k.value}
                            </div>
                            {k.sub && (
                              <div className="text-[10px] opacity-75 truncate mt-0.5">{k.sub}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Inline Horizontal Bar Chart */}
                    {m.chart && m.chart.items.length > 0 && (() => {
                      const maxVal = Math.max(
                        1,
                        ...m.chart.items.map((item) => Math.abs(Number(item.value) || 0)),
                      );
                      return (
                        <div className="rounded-xl bg-white border border-border-subtle p-3 space-y-2">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-muted">
                            {m.chart.title}
                          </div>
                          <div className="space-y-2">
                            {m.chart.items.map((item, idx) => {
                              const pct = Math.min(
                                100,
                                Math.max(
                                  Number(item.value) > 0 ? 6 : 0,
                                  Math.round((Math.abs(Number(item.value) || 0) / maxVal) * 100),
                                ),
                              );
                              const content = (
                                <div className="space-y-1 w-full">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                                      <span className="text-xs font-bold text-ink">
                                        {item.label}
                                      </span>
                                      {item.sub && (
                                        <span className="text-[10px] text-muted">{item.sub}</span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <span className="text-xs font-extrabold text-ink">
                                        {item.display_value}
                                      </span>
                                      {item.route && (
                                        <ArrowUpRight className="w-3 h-3 text-muted" />
                                      )}
                                    </div>
                                  </div>
                                  <div className="h-1.5 w-full rounded-full bg-surface-muted overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-brand-solid transition-all"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );

                              return item.route ? (
                                <button
                                  key={`${m.id}-bar-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    navigate(item.route!);
                                  }}
                                  className="w-full text-left rounded-lg p-1 -m-1 hover:bg-surface-subtle transition-colors"
                                >
                                  {content}
                                </button>
                              ) : (
                                <div key={`${m.id}-bar-${idx}`}>{content}</div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Tight Bullets */}
                    {m.bullets && m.bullets.length > 0 && (
                      <ul className="space-y-1 text-xs text-body">
                        {m.bullets.map((b, idx) => (
                          <li key={`${m.id}-b-${idx}`} className="flex items-start gap-2">
                            <span className="text-brand-text font-bold mt-0.5">•</span>
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Callout Insight */}
                    {m.callout && (
                      <div
                        className={`rounded-xl border px-3 py-2 flex items-start gap-2 ${calloutToneClasses(
                          m.callout.tone,
                        )}`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="font-bold">{m.callout.title}: </span>
                          <span>{m.callout.text}</span>
                        </div>
                      </div>
                    )}

                    {/* Matching Records / Go Directly To */}
                    {m.records && m.records.length > 0 && (
                      <div className="pt-2 border-t border-border-subtle space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted">
                          {m.records.every((r) => r.type === 'PAGE')
                            ? 'Go Directly To'
                            : 'Matching Records'}
                        </div>
                        {m.records.map((rec, idx) => (
                          <button
                            key={`${m.id}-rec-${idx}`}
                            type="button"
                            onClick={() => {
                              onClose();
                              navigate(rec.route);
                            }}
                            className={`w-full text-left p-2 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                              rec.type === 'PAGE'
                                ? 'bg-brand-bg/35 hover:bg-brand-bg/60 border-brand/25'
                                : 'bg-white hover:bg-surface-muted border-border-subtle'
                            }`}
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <div className="mt-0.5">{recordIcon(rec.type)}</div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-ink truncate">
                                    {rec.title}
                                  </span>
                                  {rec.badge && (
                                    <StatusChip
                                      label={rec.badge}
                                      tone={rec.type === 'PAGE' ? 'brand' : 'neutral'}
                                    />
                                  )}
                                </div>
                                {rec.subtitle && (
                                  <div className="text-[11px] text-muted truncate">
                                    {rec.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>
                            <ArrowUpRight className="w-3.5 h-3.5 text-muted shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Follow-up Chips */}
                    {m.follow_ups && m.follow_ups.length > 0 && (
                      <div className="pt-2 border-t border-border-subtle flex flex-wrap gap-1.5">
                        {m.follow_ups.map((f) => (
                          <button
                            key={f}
                            type="button"
                            disabled={loading}
                            onClick={() => submitQuestion(f)}
                            className="px-2.5 py-1 rounded-full bg-white hover:bg-brand-bg border border-border-subtle text-[11px] font-semibold text-brand-text transition-colors text-left"
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ),
            )
          )}

          {loading && (
            <div className="rounded-2xl rounded-bl-sm bg-surface-subtle border border-border-subtle px-3.5 py-2.5 text-xs text-muted flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-brand-text animate-pulse" />
              <span>Searching CRM & synthesizing answer...</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="p-3 border-t border-border-subtle bg-white flex items-center gap-2 shrink-0"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about customers, deals, emails, tasks..."
            disabled={loading}
            className="flex-1 h-9 px-3 rounded-full border border-border bg-surface-subtle text-xs text-ink placeholder:text-muted focus:outline-none focus:border-brand"
          />
          <Button
            type="submit"
            size="sm"
            variant="primary"
            loading={loading}
            disabled={!input.trim()}
            aria-label="Ask Copilot"
          >
            <Send className="w-3.5 h-3.5" />
          </Button>
        </form>
      </div>
    </div>
  );
};
