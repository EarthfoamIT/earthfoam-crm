import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Globe,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import { Button, Card, Skeleton, StatusChip } from '@/components/ui';

interface AiProspect {
  name: string;
  website: string | null;
  email_domain: string | null;
  country: string | null;
  city: string | null;
  business_type: string;
  icp_score: number;
  icp_tier: 'HIGH' | 'MEDIUM' | 'LOW';
  summary: string;
  why_good_fit: string;
  recommended_products: string[];
  public_email: string | null;
  suggested_outreach: string;
  already_in_crm: boolean;
  existing_company_id: number | null;
}

const PRESET_QUERIES = [
  'Organic & natural latex mattress brands in USA',
  'Eco-friendly mattress & bedding manufacturers in Germany',
  'Natural latex pillow & topper brands in Australia',
  'Luxury & hotel mattress manufacturers in UK',
];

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

export const AiProspectingPage: React.FC = () => {
  const { user, division } = useAuth();
  const canEditCompanies = canAccess(user, 'companies', 'EDIT');
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [prompt, setPrompt] = useState('');
  const [country, setCountry] = useState('');
  const [count, setCount] = useState<number>(8);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchSummary, setSearchSummary] = useState<string | null>(null);
  const [prospects, setProspects] = useState<AiProspect[]>([]);
  const [sources, setSources] = useState<Array<{ title: string; url: string }>>([]);

  const [selectedIdx, setSelectedIdx] = useState<Record<number, boolean>>({});
  const [addingIdx, setAddingIdx] = useState<Record<number, boolean>>({});
  const [bulkAdding, setBulkAdding] = useState(false);
  const [openDraftIdx, setOpenDraftIdx] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const runSearch = async (overridePrompt?: string) => {
    const q = (overridePrompt !== undefined ? overridePrompt : prompt).trim();
    if (!q) return;
    if (overridePrompt !== undefined) setPrompt(overridePrompt);

    setLoading(true);
    setError(null);
    setSelectedIdx({});
    setOpenDraftIdx({});
    setCopiedIdx(null);

    try {
      const res = await api.post('/companies/ai-prospects/search', {
        prompt: q,
        country: country.trim() || undefined,
        count,
      });
      setSearchSummary(res.data?.search_summary || null);
      setProspects(res.data?.prospects || []);
      setSources(res.data?.sources || []);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Failed to search prospects with Gemini AI. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const addProspectToCrm = async (idx: number, prospect: AiProspect) => {
    setAddingIdx((prev) => ({ ...prev, [idx]: true }));
    try {
      const notesLines = [
        `AI Prospecting (${prospect.business_type}) · ICP Score: ${prospect.icp_score}/100`,
        prospect.summary,
        prospect.why_good_fit ? `Fit: ${prospect.why_good_fit}` : '',
        prospect.recommended_products?.length
          ? `Recommended Pitch: ${prospect.recommended_products.join(', ')}`
          : '',
      ].filter(Boolean);

      const res = await api.post('/companies', {
        erp_company_id: division || user?.erp_company_id || 3,
        name: prospect.name,
        customer_type: 'POTENTIAL',
        country: prospect.country || undefined,
        city: prospect.city || undefined,
        website: prospect.website || undefined,
        email_domains: prospect.email_domain || undefined,
        lead_source: 'AI Prospecting',
        notes: notesLines.join('\n'),
        contacts: prospect.public_email
          ? [
              {
                full_name: `${prospect.name} Inquiries`,
                email: prospect.public_email,
                role_tag: 'PRIMARY',
              },
            ]
          : [],
      });

      const newId = Number(res.data?.id);
      setProspects((prev) =>
        prev.map((p, i) =>
          i === idx
            ? { ...p, already_in_crm: true, existing_company_id: newId || p.existing_company_id }
            : p,
        ),
      );
      setSelectedIdx((prev) => ({ ...prev, [idx]: false }));
      qc.invalidateQueries({ queryKey: ['companies'] });
    } catch (err: any) {
      setError(
        err?.response?.data?.message || `Could not add "${prospect.name}" to CRM.`,
      );
    } finally {
      setAddingIdx((prev) => ({ ...prev, [idx]: false }));
    }
  };

  const selectedIndices = Object.entries(selectedIdx)
    .filter(([idxStr, checked]) => checked && !prospects[Number(idxStr)]?.already_in_crm)
    .map(([idxStr]) => Number(idxStr));

  const handleBulkAdd = async () => {
    if (selectedIndices.length === 0) return;
    setBulkAdding(true);
    for (const idx of selectedIndices) {
      const p = prospects[idx];
      if (p && !p.already_in_crm) {
        await addProspectToCrm(idx, p);
      }
    }
    setBulkAdding(false);
  };

  const handleCopyOutreach = async (idx: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-brand-text" />
          AI Prospecting
        </h1>
        <p className="text-xs text-muted mt-0.5">
          Discover B2B mattress, bedding &amp; foam buyers worldwide using live Google Search +
          Gemini ICP scoring.
        </p>
      </div>

      {/* Search Card */}
      <Card className="p-3.5 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch();
          }}
          className="space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. Find organic or natural latex mattress brands and manufacturers in Germany and the UK..."
                className="w-full h-9 rounded-lg border border-border pl-9 pr-3 text-xs bg-white focus:outline-none focus:border-brand"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Country (optional)"
                className="w-36 h-9 rounded-lg border border-border px-2.5 text-xs bg-white focus:outline-none focus:border-brand"
              />
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                aria-label="Number of prospects"
                className="h-9 rounded-lg border border-border px-2 text-xs font-semibold bg-white focus:outline-none focus:border-brand"
              >
                <option value={5}>5 leads</option>
                <option value={8}>8 leads</option>
                <option value={12}>12 leads</option>
              </select>
              <Button type="submit" variant="primary" size="md" disabled={loading || !prompt.trim()}>
                {loading ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Searching...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Find Prospects
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Preset ICP Chips */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-muted">Try:</span>
            {PRESET_QUERIES.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={loading}
                onClick={() => runSearch(preset)}
                className="px-2.5 py-1 rounded-full bg-surface-subtle border border-border-subtle text-[11px] font-semibold text-body hover:bg-brand-bg hover:text-brand-text transition-colors"
              >
                {preset}
              </button>
            ))}
          </div>
        </form>

        {error ? (
          <div className="p-2.5 rounded-lg bg-[#FDE8E7] text-[#B42318] text-xs font-semibold">
            {error}
          </div>
        ) : null}
      </Card>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={`sk-pros-${i}`} className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-3/4" />
            </Card>
          ))}
        </div>
      ) : null}

      {/* Results */}
      {!loading && prospects.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs text-muted">
              <span className="font-bold text-ink">{prospects.length} prospects</span>
              {searchSummary ? ` — ${searchSummary}` : ''}
            </div>

            {canEditCompanies && selectedIndices.length > 0 ? (
              <Button
                variant="primary"
                size="sm"
                onClick={handleBulkAdd}
                disabled={bulkAdding}
              >
                <Plus className="w-3.5 h-3.5" />
                {bulkAdding
                  ? 'Adding Selected...'
                  : `Add ${selectedIndices.length} Selected to CRM`}
              </Button>
            ) : null}
          </div>

          <div className="space-y-2.5">
            {prospects.map((p, idx) => {
              const isDraftOpen = Boolean(openDraftIdx[idx]);
              const isAdding = Boolean(addingIdx[idx]);
              return (
                <Card key={`${p.name}-${idx}`} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {canEditCompanies ? (
                        <input
                          type="checkbox"
                          disabled={p.already_in_crm || bulkAdding}
                          checked={Boolean(selectedIdx[idx])}
                          onChange={(e) =>
                            setSelectedIdx((prev) => ({ ...prev, [idx]: e.target.checked }))
                          }
                          className="mt-1 rounded border-border"
                        />
                      ) : null}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-extrabold text-ink">{p.name}</h3>
                          <StatusChip
                            label={`${p.icp_tier === 'HIGH' ? 'High Fit' : p.icp_tier === 'LOW' ? 'Low Fit' : 'Medium Fit'} · ${p.icp_score}/100`}
                            tone={tierTone(p.icp_tier)}
                          />
                          <StatusChip label={p.business_type} tone="neutral" />
                        </div>

                        <div className="flex items-center gap-3 flex-wrap text-[11px] text-muted">
                          {p.country || p.city ? (
                            <span className="inline-flex items-center gap-1">
                              <Globe className="w-3 h-3" />
                              {[p.city, p.country].filter(Boolean).join(', ')}
                            </span>
                          ) : null}
                          {p.website ? (
                            <a
                              href={p.website.startsWith('http') ? p.website : `https://${p.website}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-brand-text hover:underline font-semibold"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {p.email_domain || p.website}
                            </a>
                          ) : null}
                          {p.public_email ? (
                            <span className="inline-flex items-center gap-1 text-body">
                              <Mail className="w-3 h-3" />
                              {p.public_email}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {p.already_in_crm ? (
                        <Button
                          variant="outlined"
                          size="sm"
                          onClick={() =>
                            navigate(
                              p.existing_company_id
                                ? `/companies?open=${p.existing_company_id}`
                                : '/companies',
                            )
                          }
                        >
                          <Check className="w-3.5 h-3.5 text-[#067647]" />
                          In CRM · Open
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Button>
                      ) : canEditCompanies ? (
                        <Button
                          variant="tonal"
                          size="sm"
                          onClick={() => addProspectToCrm(idx, p)}
                          disabled={isAdding || bulkAdding}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {isAdding ? 'Adding...' : 'Add to CRM'}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <p className="text-xs text-body leading-snug">{p.summary}</p>
                  {p.why_good_fit ? (
                    <p className="text-[11px] text-muted">
                      <span className="font-bold text-ink">Why they fit:</span> {p.why_good_fit}
                    </p>
                  ) : null}

                  <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                    <div className="flex items-center gap-1 flex-wrap">
                      {p.recommended_products?.map((prod, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded-full bg-brand-bg text-[10px] font-semibold text-brand-text"
                        >
                          Pitch: {prod}
                        </span>
                      ))}
                    </div>

                    {p.suggested_outreach ? (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenDraftIdx((prev) => ({ ...prev, [idx]: !isDraftOpen }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-text hover:underline"
                      >
                        {isDraftOpen ? (
                          <>
                            Hide Cold Intro <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            View Cold Intro <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>

                  {isDraftOpen && p.suggested_outreach ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleCopyOutreach(idx, p.suggested_outreach)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-subtle border border-border text-[11px] font-semibold text-ink hover:bg-surface-muted"
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check className="w-3 h-3 text-[#067647]" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy Intro
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-body bg-surface-subtle rounded-lg p-2.5 border border-border-subtle leading-relaxed">
                        {p.suggested_outreach}
                      </pre>
                    </div>
                  ) : null}
                </Card>
              );
            })}
          </div>

          {sources.length > 0 ? (
            <div className="flex items-center gap-2 flex-wrap pt-1 text-[11px] text-muted">
              <span className="font-semibold">Web Sources:</span>
              {sources.map((s, idx) => (
                <a
                  key={idx}
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-brand-text hover:underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  {s.title}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
