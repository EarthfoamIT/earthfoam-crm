import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, Skeleton, StatusChip } from '@/components/ui';
import { formatDate } from '@/lib/date';

interface CompanyAiResearchData {
  icp_score: number;
  icp_tier: 'HIGH' | 'MEDIUM' | 'LOW';
  icp_reason: string;
  company_summary: string;
  business_model: string;
  products_sold: string[];
  latex_organic_signals: string;
  recommended_earthfoam_products: string[];
  pitch_angle: string;
  suggested_outreach_draft?: string;
  sources?: Array<{ title: string; url: string }>;
}

interface CompanyAiResearchResponse {
  cached: boolean;
  company_id: number;
  icp_score?: number;
  icp_tier?: string;
  model?: string;
  researched_at?: string;
  research: CompanyAiResearchData | null;
}

function tierTone(tier?: string): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (String(tier || '').toUpperCase()) {
    case 'HIGH':
      return 'success';
    case 'MEDIUM':
      return 'warning';
    case 'LOW':
      return 'danger';
    default:
      return 'neutral';
  }
}

function tierLabel(tier?: string, score?: number): string {
  const t = String(tier || 'MEDIUM').toUpperCase();
  const s = typeof score === 'number' ? ` · ${score}/100` : '';
  if (t === 'HIGH') return `High ICP Fit${s}`;
  if (t === 'LOW') return `Low ICP Fit${s}`;
  return `Medium ICP Fit${s}`;
}

export const CompanyAiResearch: React.FC<{
  companyId: number;
  companyName?: string;
}> = ({ companyId }) => {
  const [fetchingCache, setFetchingCache] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<CompanyAiResearchResponse | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setCollapsed(true);
    setShowDraft(false);
    setCopied(false);
    setFetchingCache(true);

    api
      .get(`/companies/${companyId}/ai-research`)
      .then((res) => {
        if (!cancelled) {
          setData(res.data);
          setCollapsed(Boolean(res.data?.cached && res.data?.research));
        }
      })
      .catch(() => {
        // non-blocking cache check
      })
      .finally(() => {
        if (!cancelled) setFetchingCache(false);
      });

    return () => {
      cancelled = true;
    };
  }, [companyId]);

  const handleRunResearch = async (refresh = false) => {
    setRunning(true);
    setError(null);
    setCollapsed(false);
    setShowDraft(false);
    setCopied(false);

    try {
      const res = await api.post(`/companies/${companyId}/ai-research`, { refresh });
      setData(res.data);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Failed to research company with Gemini AI. Please try again.',
      );
    } finally {
      setRunning(false);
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

  const research = data?.research;

  return (
    <div className="rounded-xl border border-border-subtle bg-surface-subtle/50 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-ink flex-wrap">
          <Sparkles className="w-3.5 h-3.5 text-brand-text shrink-0" />
          <span>AI Company Research &amp; ICP Fit</span>
          {research && collapsed ? (
            <StatusChip
              label={tierLabel(research.icp_tier, research.icp_score)}
              tone={tierTone(research.icp_tier)}
            />
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {research ? (
            <>
              <Button
                variant="outlined"
                size="sm"
                onClick={() => handleRunResearch(true)}
                disabled={running}
                title="Re-run live web research"
              >
                <RefreshCw className={`w-3 h-3 ${running ? 'animate-spin' : ''}`} />
                {running ? 'Researching...' : 'Refresh'}
              </Button>
              <button
                type="button"
                onClick={() => setCollapsed((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-muted hover:text-ink px-1.5"
              >
                {collapsed ? (
                  <>
                    Show <ChevronDown className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Hide <ChevronUp className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </>
          ) : (
            <Button
              variant="tonal"
              size="sm"
              onClick={() => handleRunResearch(false)}
              disabled={running || fetchingCache}
            >
              {running ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Researching Web...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Research with AI
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {error ? (
        <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] text-xs font-semibold">
          {error}
        </div>
      ) : null}

      {running ? (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-28 rounded-full" />
            <Skeleton className="h-5 w-32 rounded-full" />
          </div>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-4/5" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Skeleton className="h-14 w-full rounded-lg" />
            <Skeleton className="h-14 w-full rounded-lg" />
          </div>
        </div>
      ) : null}

      {!running && !research && !fetchingCache && !error ? (
        <p className="text-[11px] text-muted leading-snug">
          Uses live Google Search + Gemini to check what this company sells, whether they carry
          natural latex or organic bedding, and scores their ICP fit for Earthfoam (saved to CRM).
        </p>
      ) : null}

      {!running && research && !collapsed ? (
        <div className="space-y-2.5">
          {/* ICP & Business Model Badges */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <StatusChip
                label={tierLabel(research.icp_tier, research.icp_score)}
                tone={tierTone(research.icp_tier)}
              />
              {research.business_model ? (
                <StatusChip label={research.business_model} tone="neutral" />
              ) : null}
            </div>
            {data?.researched_at ? (
              <span className="text-[10px] text-muted">
                Saved · {formatDate(data.researched_at)}
              </span>
            ) : null}
          </div>

          {/* Summary & ICP Reason */}
          <div className="bg-white rounded-lg p-2.5 border border-border-subtle space-y-1 text-xs">
            <p className="text-ink leading-snug">{research.company_summary}</p>
            {research.icp_reason ? (
              <p className="text-[11px] text-body">
                <span className="font-bold text-ink">ICP Fit:</span> {research.icp_reason}
              </p>
            ) : null}
            {research.latex_organic_signals ? (
              <p className="text-[11px] text-body">
                <span className="font-bold text-ink">Latex / Organic Signals:</span>{' '}
                {research.latex_organic_signals}
              </p>
            ) : null}
          </div>

          {/* Products Sold & Pitch Products */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {research.products_sold?.length > 0 ? (
              <div className="bg-white rounded-lg p-2 border border-border-subtle space-y-1">
                <div className="text-[11px] font-extrabold text-ink">What They Sell</div>
                <div className="flex flex-wrap gap-1">
                  {research.products_sold.map((p, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-full bg-surface-muted text-[10px] font-semibold text-body"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {research.recommended_earthfoam_products?.length > 0 ? (
              <div className="bg-white rounded-lg p-2 border border-border-subtle space-y-1">
                <div className="text-[11px] font-extrabold text-ink">
                  Recommended Earthfoam Pitch
                </div>
                <div className="flex flex-wrap gap-1">
                  {research.recommended_earthfoam_products.map((p, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-full bg-brand-bg text-[10px] font-semibold text-brand-text"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {research.pitch_angle ? (
            <div className="bg-white rounded-lg p-2 border border-border-subtle text-[11px] text-body leading-snug">
              <span className="font-extrabold text-ink">Pitch Angle:</span> {research.pitch_angle}
            </div>
          ) : null}

          {/* Outreach Draft & Sources */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {research.suggested_outreach_draft ? (
              <button
                type="button"
                onClick={() => setShowDraft((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-text hover:underline"
              >
                {showDraft ? (
                  <>
                    Hide Suggested Outreach Draft <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    View Suggested Outreach Draft <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            ) : (
              <span />
            )}

            {showDraft && research.suggested_outreach_draft ? (
              <button
                type="button"
                onClick={() => handleCopyDraft(research.suggested_outreach_draft!)}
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

          {showDraft && research.suggested_outreach_draft ? (
            <pre className="whitespace-pre-wrap font-sans text-xs text-body bg-white rounded-lg p-2.5 border border-border-subtle leading-relaxed">
              {research.suggested_outreach_draft}
            </pre>
          ) : null}

          {research.sources && research.sources.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[10px] font-semibold text-muted">Sources:</span>
              {research.sources.slice(0, 4).map((s, idx) => (
                <a
                  key={idx}
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-[10px] text-brand-text hover:underline max-w-[160px] truncate"
                >
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{s.title}</span>
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
