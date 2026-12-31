import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  CheckSquare,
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

interface CopilotRecord {
  type: 'COMPANY' | 'OPPORTUNITY' | 'EMAIL' | 'TASK';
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
  records?: CopilotRecord[];
  follow_ups?: string[];
  error?: boolean;
}

const ADMIN_STARTERS = [
  'Which customers have unanswered emails?',
  'Show open deals with >= 70% win probability',
  'Which current customers have been silent for 45+ days?',
  'Summarize pipeline health by region',
  'Show all overdue follow-up tasks',
];

const REP_STARTERS = [
  'Which of my customers have unanswered emails?',
  'What are my overdue or upcoming tasks?',
  'Show my open deals closing soon',
  'Which of my accounts have been silent for 30+ days?',
  'Show my current customers',
];

function recordIcon(type: CopilotRecord['type']) {
  switch (type) {
    case 'EMAIL':
      return <Inbox className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    case 'OPPORTUNITY':
      return <Kanban className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    case 'TASK':
      return <CheckSquare className="w-3.5 h-3.5 text-brand-text shrink-0" />;
    default:
      return <Building2 className="w-3.5 h-3.5 text-brand-text shrink-0" />;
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
      text: m.text,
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
        text: data.answer || 'Here is what I found.',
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

      <div className="relative z-10 w-full max-w-lg bg-white h-full shadow-2xl border-l border-border-subtle flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-xl bg-brand-bg text-brand-text flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-ink truncate">Ask Earthfoam CRM</h2>
              <p className="text-[11px] text-muted truncate">
                Plain-English search across your visible accounts, deals & emails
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
                  Copilot respects your team & country visibility and links straight to matching records.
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
                    className={`rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-xs border ${
                      m.error
                        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                        : 'bg-surface-subtle border-border-subtle text-ink'
                    }`}
                  >
                    <div className="whitespace-pre-line leading-relaxed">{m.text}</div>

                    {m.records && m.records.length > 0 && (
                      <div className="mt-2.5 pt-2.5 border-t border-border-subtle space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-muted">
                          Matching Records
                        </div>
                        {m.records.map((rec, idx) => (
                          <button
                            key={`${m.id}-rec-${idx}`}
                            type="button"
                            onClick={() => {
                              onClose();
                              navigate(rec.route);
                            }}
                            className="w-full text-left p-2 rounded-xl bg-white hover:bg-surface-muted border border-border-subtle transition-colors flex items-center justify-between gap-2"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <div className="mt-0.5">{recordIcon(rec.type)}</div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-ink truncate">
                                    {rec.title}
                                  </span>
                                  {rec.badge && <StatusChip label={rec.badge} tone="neutral" />}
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

                    {m.follow_ups && m.follow_ups.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-border-subtle flex flex-wrap gap-1.5">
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
