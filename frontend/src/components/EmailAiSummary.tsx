import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  MessageSquareReply,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, Skeleton, StatusChip } from '@/components/ui';
import { formatDate } from '@/lib/date';

interface EmailAiSummaryResult {
  company_id: number;
  company_name: string;
  emails_analyzed: number;
  inbound_count: number;
  outbound_count: number;
  date_range: { from: string; to: string } | null;
  mode?: 'short' | 'detailed';
  model?: string;
  message?: string;
  summary: {
    overview: string;
    key_points: string[];
    reply_status: {
      has_customer_reply: boolean;
      last_sender: 'CUSTOMER' | 'EARTHFOAM';
      status_label: string;
      detail: string;
    };
    sentiment: {
      label: 'POSITIVE' | 'NEUTRAL' | 'CAUTIOUS' | 'NEGATIVE';
      reason: string;
    };
    next_steps: string[];
    followup_draft?: string;
  } | null;
}

interface EmailAiSummaryProps {
  companyId: number;
  companyName?: string;
  totalEmails?: number;
  compact?: boolean;
  selectedEmailIds?: number[];
  selectedThreadCount?: number;
  onClearSelection?: () => void;
}

function sentimentTone(label?: string): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (String(label || '').toUpperCase()) {
    case 'POSITIVE':
      return 'success';
    case 'CAUTIOUS':
      return 'warning';
    case 'NEGATIVE':
      return 'danger';
    default:
      return 'neutral';
  }
}

function sentimentLabel(label?: string): string {
  switch (String(label || '').toUpperCase()) {
    case 'POSITIVE':
      return 'Positive Sentiment';
    case 'CAUTIOUS':
      return 'Cautious Sentiment';
    case 'NEGATIVE':
      return 'Negative Sentiment';
    default:
      return 'Neutral Sentiment';
  }
}

export const EmailAiSummary: React.FC<EmailAiSummaryProps> = ({
  companyId,
  companyName,
  totalEmails,
  compact = false,
  selectedEmailIds,
  selectedThreadCount,
  onClearSelection,
}) => {
  const [countInput, setCountInput] = useState<string>('5');
  const [mode, setMode] = useState<'short' | 'detailed'>('short');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<EmailAiSummaryResult | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setData(null);
    setError(null);
    setMode('short');
    setCollapsed(false);
    setShowDraft(false);
    setCopied(false);
  }, [companyId]);

  const hasSelection = Boolean(selectedEmailIds && selectedEmailIds.length > 0);

  const handleSummarize = async (overrideMode?: 'short' | 'detailed') => {
    const targetMode = overrideMode || mode;
    const parsed = parseInt(countInput, 10);
    const count = Number.isFinite(parsed) ? Math.max(1, Math.min(50, parsed)) : 5;
    setCountInput(String(count));
    setLoading(true);
    setError(null);
    setCollapsed(false);
    setShowDraft(false);
    setCopied(false);

    try {
      const payload = hasSelection
        ? { emailIds: selectedEmailIds, mode: targetMode }
        : { count, mode: targetMode };
      const res = await api.post(`/companies/${companyId}/emails/summarize`, payload);
      setData(res.data);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Failed to summarize emails with Gemini AI. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyDraft = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const noEmails = totalEmails === 0;

  return (
    <div className="space-y-2">
      {/* Inline Control Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {hasSelection ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-text bg-brand-bg/70 border border-brand/25 px-2.5 py-1 rounded-lg">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                {selectedThreadCount || 1} thread(s) · {selectedEmailIds!.length} email(s)
              </span>
              {onClearSelection ? (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="ml-1 underline text-[11px] text-muted hover:text-ink"
                >
                  Clear
                </button>
              ) : null}
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-xs text-body font-medium">
              <Sparkles className="w-3.5 h-3.5 text-brand-text shrink-0" />
              <span>Analyze last</span>
              <input
                type="number"
                min={1}
                max={50}
                value={countInput}
                onChange={(e) => setCountInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !loading && !noEmails) {
                    e.preventDefault();
                    handleSummarize();
                  }
                }}
                aria-label="Number of recent emails to summarize"
                className="w-14 h-7 rounded-lg border border-border px-2 text-xs font-bold text-ink text-center bg-white focus:outline-none focus:border-brand"
              />
              <span>emails</span>
            </div>
          )}

          <div className="inline-flex items-center rounded-lg border border-border bg-surface-subtle p-0.5">
            {(['short', 'detailed'] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={loading || noEmails}
                onClick={() => {
                  setMode(m);
                  if (data?.summary && m !== (data.mode || mode) && !loading && !noEmails) {
                    handleSummarize(m);
                  }
                }}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold capitalize transition-colors ${
                  mode === m
                    ? 'bg-white text-ink shadow-sm'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <Button
            variant="tonal"
            size="sm"
            onClick={() => handleSummarize()}
            disabled={loading || noEmails}
          >
            {loading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Summarizing...
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                {hasSelection ? 'Summarize Selected' : 'Summarize AI'}
              </>
            )}
          </Button>
        </div>

        {data?.summary ? (
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink"
          >
            {collapsed ? (
              <>
                Show Summary
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                Hide Summary
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        ) : null}
      </div>

      {/* Error State */}
      {error ? (
        <div className="p-2.5 rounded-xl bg-[#FDE8E7] border border-[#B42318]/20 text-xs font-semibold text-[#B42318]">
          {error}
        </div>
      ) : null}

      {/* Loading Skeleton */}
      {loading ? (
        <div className="p-3 rounded-xl border border-border-subtle bg-surface-subtle/60 space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Skeleton className="h-5 w-28 rounded-full" />
            <Skeleton className="h-5 w-36 rounded-full" />
            <Skeleton className="h-3.5 w-40" />
          </div>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-5/6" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <Skeleton className="h-14 w-full rounded-lg" />
            <Skeleton className="h-14 w-full rounded-lg" />
          </div>
        </div>
      ) : null}

      {/* Empty Message */}
      {!loading && data && !data.summary && data.message ? (
        <div className="p-2.5 rounded-xl border border-border-subtle bg-surface-subtle text-xs text-muted">
          {data.message}
        </div>
      ) : null}

      {/* Summary Result Card */}
      {!loading && data?.summary && !collapsed ? (
        <div
          className={`rounded-xl border border-border-subtle bg-surface-subtle/50 ${
            compact ? 'p-2.5' : 'p-3'
          } space-y-2`}
        >
          {/* Status & Sentiment Header */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <StatusChip
                label={sentimentLabel(data.summary.sentiment?.label)}
                tone={sentimentTone(data.summary.sentiment?.label)}
              />
              <StatusChip
                label={
                  data.summary.reply_status?.status_label ||
                  (data.summary.reply_status?.has_customer_reply
                    ? 'Customer Replied'
                    : 'No Reply Yet')
                }
                tone={data.summary.reply_status?.has_customer_reply ? 'info' : 'warning'}
              />
            </div>
            <div className="text-[11px] text-muted">
              {companyName ? `${companyName} · ` : ''}
              {data.emails_analyzed} email{data.emails_analyzed === 1 ? '' : 's'} ({data.inbound_count} in /{' '}
              {data.outbound_count} out)
              {data.date_range?.from && data.date_range?.to
                ? ` · ${formatDate(data.date_range.from)} – ${formatDate(data.date_range.to)}`
                : ''}
            </div>
          </div>

          {/* Executive Overview */}
          <p className="text-xs text-ink leading-snug">{data.summary.overview}</p>

          {/* Compact Reply & Tone Readout */}
          <div className="text-[11px] text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {data.summary.reply_status?.detail ? (
              <span className="inline-flex items-center gap-1">
                <MessageSquareReply className="w-3 h-3 text-brand-text shrink-0" />
                <span>{data.summary.reply_status.detail}</span>
              </span>
            ) : null}
            {data.summary.sentiment?.reason ? (
              <span>· Tone: {data.summary.sentiment.reason}</span>
            ) : null}
          </div>

          {/* Key Points & Next Steps */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {data.summary.key_points?.length > 0 ? (
              <div className="bg-white rounded-lg p-2 border border-border-subtle space-y-1">
                <div className="text-[11px] font-extrabold text-ink">Key Points</div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-body leading-snug">
                  {(
                    (data.mode || mode) === 'short'
                      ? data.summary.key_points.slice(0, 4)
                      : data.summary.key_points
                  ).map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {data.summary.next_steps?.length > 0 ? (
              <div className="bg-white rounded-lg p-2 border border-border-subtle space-y-1">
                <div className="text-[11px] font-extrabold text-ink">Next Steps</div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-body leading-snug">
                  {(
                    (data.mode || mode) === 'short'
                      ? data.summary.next_steps.slice(0, 3)
                      : data.summary.next_steps
                  ).map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {/* Optional Follow-Up Draft */}
          {data.summary.followup_draft ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowDraft((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-text hover:underline"
                >
                  {showDraft ? (
                    <>
                      Hide Suggested Follow-Up Draft
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      View Suggested Follow-Up Draft
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
                {showDraft ? (
                  <button
                    type="button"
                    onClick={() => handleCopyDraft(data.summary!.followup_draft!)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-border text-[11px] font-semibold text-ink hover:bg-surface-muted"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-[#067647]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy Draft
                      </>
                    )}
                  </button>
                ) : null}
              </div>
              {showDraft ? (
                <pre className="whitespace-pre-wrap font-sans text-xs text-body bg-white rounded-lg p-2.5 border border-border-subtle leading-relaxed">
                  {data.summary.followup_draft}
                </pre>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
