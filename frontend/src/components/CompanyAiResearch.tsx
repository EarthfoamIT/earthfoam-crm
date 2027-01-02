import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, Skeleton, StatusChip } from '@/components/ui';
import { formatDate } from '@/lib/date';

interface QualifyingAnswer {
  question: string;
  status: 'YES' | 'NO' | 'UNKNOWN';
  answer: string;
  evidence_url?: string | null;
}

interface CompanyAiResearchData {
  icp_score: number;
  icp_tier: 'HIGH' | 'MEDIUM' | 'LOW';
  icp_reason: string;
  company_summary: string;
  business_model: string;
  products_sold: string[];
  latex_organic_signals: string;
  qualifying_answers?: QualifyingAnswer[];
  recommended_earthfoam_products: string[];
  pitch_angle: string;
  suggested_subject?: string;
  suggested_outreach_draft?: string;
  suggested_whatsapp_draft?: string;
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

interface DiscoveredContact {
  full_name: string;
  title: string | null;
  role_tag: string;
  email: string | null;
  phone: string | null;
  linkedin: string | null;
  source_url: string | null;
  confidence: string;
}

function safeHttpUrl(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return null;
}

function waDraftUrl(phone?: string | null, text?: string): string {
  const digits = String(phone || '').replace(/\D+/g, '');
  const q = text ? `?text=${encodeURIComponent(text)}` : '';
  return digits.length >= 7 ? `https://wa.me/${digits}${q}` : `https://wa.me/${q}`;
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
  companyWebsite?: string | null;
  companyCountry?: string | null;
  primaryEmail?: string | null;
  primaryWhatsapp?: string | null;
  canEditContacts?: boolean;
}> = ({
  companyId,
  companyName,
  companyWebsite,
  companyCountry,
  primaryEmail,
  primaryWhatsapp,
  canEditContacts,
}) => {
  const qc = useQueryClient();
  const [fetchingCache, setFetchingCache] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<CompanyAiResearchResponse | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [draftChannel, setDraftChannel] = useState<'email' | 'whatsapp'>('email');
  const [copied, setCopied] = useState(false);

  // Key Contacts Discovery state
  const [findingContacts, setFindingContacts] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [discoveredContacts, setDiscoveredContacts] = useState<DiscoveredContact[] | null>(null);
  const [savingIdx, setSavingIdx] = useState<Record<number, boolean>>({});
  const [savedIdx, setSavedIdx] = useState<Record<number, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setCollapsed(true);
    setShowDraft(false);
    setCopied(false);
    setDiscoveredContacts(null);
    setContactsError(null);
    setSavedIdx({});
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

  const handleFindContacts = async () => {
    setFindingContacts(true);
    setContactsError(null);
    setSavedIdx({});
    try {
      const res = await api.post('/companies/ai-prospects/find-contacts', {
        companyId,
        name: companyName,
        website: companyWebsite || undefined,
        country: companyCountry || undefined,
      });
      setDiscoveredContacts(res.data?.contacts || []);
    } catch (err: any) {
      setContactsError(
        err?.response?.data?.message || 'Failed to find public contacts for this company.',
      );
    } finally {
      setFindingContacts(false);
    }
  };

  const handleSaveContact = async (idx: number, c: DiscoveredContact) => {
    if (!c.email && !c.phone) return;
    setSavingIdx((p) => ({ ...p, [idx]: true }));
    setContactsError(null);
    try {
      await api.post('/contacts', {
        company_id: companyId,
        full_name: c.full_name,
        title: c.title || undefined,
        role_tag: c.role_tag || 'OTHER',
        email: c.email || undefined,
        phone: c.phone || undefined,
        linkedin: c.linkedin || undefined,
        lead_source: 'AI Contact Discovery',
      });
      setSavedIdx((p) => ({ ...p, [idx]: true }));
      qc.invalidateQueries({ queryKey: ['company-detail', companyId] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    } catch (err: any) {
      setContactsError(err?.response?.data?.message || 'Failed to save contact to CRM.');
    } finally {
      setSavingIdx((p) => ({ ...p, [idx]: false }));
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
  const emailFullText = research?.suggested_outreach_draft
    ? `${research.suggested_subject ? `Subject: ${research.suggested_subject}\n\n` : ''}${research.suggested_outreach_draft}`
    : '';
  const mailtoHref =
    research?.suggested_outreach_draft
      ? `mailto:${encodeURIComponent(primaryEmail || '')}?subject=${encodeURIComponent(
          research.suggested_subject || `Earthfoam Natural Latex — ${companyName || ''}`.trim(),
        )}&body=${encodeURIComponent(research.suggested_outreach_draft)}`
      : '#';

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

        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            variant="outlined"
            size="sm"
            onClick={handleFindContacts}
            disabled={findingContacts}
            title="Search public web & LinkedIn for decision-makers at this company"
          >
            {findingContacts ? (
              <>
                <RefreshCw className="w-3 h-3 animate-spin" />
                Finding Contacts...
              </>
            ) : (
              <>
                <Users className="w-3 h-3" />
                Find Key Contacts
              </>
            )}
          </Button>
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

      {contactsError ? (
        <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] text-xs font-semibold">
          {contactsError}
        </div>
      ) : null}

      {discoveredContacts !== null ? (
        <div className="bg-white rounded-lg p-2.5 border border-border-subtle space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-ink flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-brand-text" />
              Public Key Contacts Found ({discoveredContacts.length})
            </span>
            <button
              type="button"
              onClick={() => setDiscoveredContacts(null)}
              className="text-[10px] font-semibold text-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
          {discoveredContacts.length === 0 ? (
            <p className="text-[11px] text-muted">
              No publicly listed decision-makers or procurement emails were found.
            </p>
          ) : (
            <div className="space-y-1.5">
              {discoveredContacts.map((c, idx) => {
                const li = safeHttpUrl(c.linkedin);
                const src = safeHttpUrl(c.source_url);
                const canSave = Boolean(canEditContacts && (c.email || c.phone));
                return (
                  <div
                    key={idx}
                    className="p-2 rounded-lg bg-surface-subtle border border-border-subtle flex items-start justify-between gap-2 flex-wrap text-[11px]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-ink flex items-center gap-1.5 flex-wrap">
                        <span>{c.full_name}</span>
                        {c.title ? <span className="font-normal text-muted">· {c.title}</span> : null}
                        <StatusChip
                          label={c.confidence}
                          tone={
                            c.confidence === 'HIGH'
                              ? 'success'
                              : c.confidence === 'LOW'
                                ? 'neutral'
                                : 'info'
                          }
                        />
                      </div>
                      <div className="text-body flex items-center gap-2.5 flex-wrap">
                        {c.email ? <span>{c.email}</span> : null}
                        {c.phone ? <span>{c.phone}</span> : null}
                        {!c.email && !c.phone ? (
                          <span className="text-muted">No public email/phone listed</span>
                        ) : null}
                        {li ? (
                          <a
                            href={li}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 font-semibold text-brand-text hover:underline"
                          >
                            <ExternalLink className="w-2.5 h-2.5" />
                            LinkedIn
                          </a>
                        ) : null}
                        {src ? (
                          <a
                            href={src}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-muted hover:underline"
                          >
                            Source
                          </a>
                        ) : null}
                      </div>
                    </div>
                    {canSave ? (
                      <Button
                        variant={savedIdx[idx] ? 'outlined' : 'tonal'}
                        size="sm"
                        disabled={Boolean(savingIdx[idx] || savedIdx[idx])}
                        onClick={() => handleSaveContact(idx, c)}
                      >
                        {savedIdx[idx] ? (
                          <>
                            <Check className="w-3 h-3" />
                            Saved
                          </>
                        ) : savingIdx[idx] ? (
                          'Saving...'
                        ) : (
                          <>
                            <Plus className="w-3 h-3" />
                            Save to Contacts
                          </>
                        )}
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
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
          Uses live Google Search + Gemini to answer Earthfoam qualifying questions, check natural
          latex &amp; organic certifications, and draft tailored Email &amp; WhatsApp outreach.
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

          {/* Earthfoam Qualifying Checklist */}
          {research.qualifying_answers && research.qualifying_answers.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {research.qualifying_answers.map((qa, idx) => {
                const ev = safeHttpUrl(qa.evidence_url);
                return (
                  <div
                    key={idx}
                    className="bg-white rounded-lg p-2 border border-border-subtle space-y-1 text-[11px]"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="font-bold text-ink leading-snug">{qa.question}</span>
                      <StatusChip
                        label={qa.status === 'UNKNOWN' ? 'Not found' : qa.status}
                        tone={
                          qa.status === 'YES'
                            ? 'success'
                            : qa.status === 'NO'
                              ? 'neutral'
                              : 'warning'
                        }
                      />
                    </div>
                    <p className="text-body leading-snug">{qa.answer}</p>
                    {ev ? (
                      <a
                        href={ev}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-brand-text hover:underline"
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        Verify source
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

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

          {/* Outreach Drafts (Email + WhatsApp) */}
          {(research.suggested_outreach_draft || research.suggested_whatsapp_draft) ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowDraft((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-text hover:underline"
                >
                  {showDraft ? (
                    <>
                      Hide Intro Drafts (Email / WhatsApp) <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      View 1-Click Intro Drafts (Email / WhatsApp){' '}
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>

                {showDraft ? (
                  <div className="inline-flex items-center rounded-lg border border-border bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setDraftChannel('email');
                        setCopied(false);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                        draftChannel === 'email' ? 'bg-brand-bg text-brand-text' : 'text-muted'
                      }`}
                    >
                      <Mail className="w-3 h-3" />
                      Email
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftChannel('whatsapp');
                        setCopied(false);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                        draftChannel === 'whatsapp'
                          ? 'bg-[#DCFCE7] text-[#067647]'
                          : 'text-muted'
                      }`}
                    >
                      <MessageCircle className="w-3 h-3" />
                      WhatsApp
                    </button>
                  </div>
                ) : null}
              </div>

              {showDraft ? (
                draftChannel === 'email' ? (
                  <div className="bg-white rounded-lg p-2.5 border border-border-subtle space-y-2">
                    {research.suggested_subject ? (
                      <div className="text-[11px] font-bold text-ink">
                        Subject: {research.suggested_subject}
                      </div>
                    ) : null}
                    <pre className="whitespace-pre-wrap font-sans text-xs text-body leading-relaxed">
                      {research.suggested_outreach_draft || 'No email draft generated.'}
                    </pre>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleCopyDraft(emailFullText)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-subtle border border-border text-[11px] font-semibold text-ink hover:bg-surface-muted"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3 h-3 text-[#067647]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copy Email
                          </>
                        )}
                      </button>
                      {research.suggested_outreach_draft ? (
                        <a
                          href={mailtoHref}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-brand-bg text-brand-text text-[11px] font-semibold hover:opacity-90"
                        >
                          <Mail className="w-3 h-3" />
                          Open in Email
                        </a>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="bg-white rounded-lg p-2.5 border border-border-subtle space-y-2">
                    <pre className="whitespace-pre-wrap font-sans text-xs text-body leading-relaxed">
                      {research.suggested_whatsapp_draft ||
                        'No WhatsApp draft generated. Click Refresh to generate.'}
                    </pre>
                    <div className="flex items-center gap-2 flex-wrap">
                      {research.suggested_whatsapp_draft ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCopyDraft(research.suggested_whatsapp_draft!)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-subtle border border-border text-[11px] font-semibold text-ink hover:bg-surface-muted"
                          >
                            {copied ? (
                              <>
                                <Check className="w-3 h-3 text-[#067647]" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copy WhatsApp
                              </>
                            )}
                          </button>
                          <a
                            href={waDraftUrl(primaryWhatsapp, research.suggested_whatsapp_draft)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#DCFCE7] text-[#067647] text-[11px] font-semibold hover:opacity-90"
                          >
                            <MessageCircle className="w-3 h-3" />
                            Open in WhatsApp
                          </a>
                        </>
                      ) : null}
                    </div>
                  </div>
                )
              ) : null}
            </div>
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
