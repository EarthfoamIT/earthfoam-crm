import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  ListChecks,
  Mail,
  Megaphone,
  MessageCircle,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import { Button, Card, SearchSelect, Skeleton, SlideOverDrawer, StatusChip } from '@/components/ui';

function safeHttpUrl(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return null;
}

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
  source_title?: string | null;
  source_url?: string | null;
  suggested_outreach: string;
  already_in_crm: boolean;
  existing_company_id: number | null;
  existing_customer_type?: string | null;
}

interface QualifyingAnswer {
  question: string;
  status: 'YES' | 'NO' | 'UNKNOWN';
  answer: string;
  evidence_url?: string | null;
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

interface DeepDiveResult {
  name: string;
  model?: string;
  sources?: Array<{ title: string; url: string }>;
  deep_dive: {
    company_overview: string;
    vision_mission: string;
    recent_news: Array<{ headline: string; date: string; summary: string }>;
    qualifying_answers?: QualifyingAnswer[];
    marketing_hooks: string[];
    target_audience: string;
    products_and_certifications: string[];
    decision_maker_roles: string[];
    earthfoam_pitch_strategy: string;
    suggested_subject?: string;
    cold_outreach_draft: string;
    whatsapp_outreach_draft?: string;
  };
}

const EXPORT_PRESET_QUERIES = [
  'Organic & natural latex mattress brands in USA',
  'Eco-friendly mattress & bedding manufacturers in Germany',
  'Natural latex pillow & topper brands in Australia',
  'Luxury & hotel mattress manufacturers in UK',
];

const RETAIL_PRESET_QUERIES = [
  'Boutique eco hotels & luxury villas in Sri Lanka (Southern & Central Province)',
  'Luxury furniture & home lifestyle stores in Colombo Sri Lanka',
  'Bedding & mattress retailers in Sri Lanka',
  'Hospitality procurement & resort chains in Sri Lanka',
];

const DEFAULT_EXPORT_CRITERIA = [
  'Sells natural/organic latex bedding?',
  'Mentions GOLS, GOTS, OEKO-TEX, or Eco-Institut?',
  'Business model (OEM / DTC Brand / Retailer / Hospitality)',
  'Price tier & product breadth',
];

const DEFAULT_RETAIL_CRITERIA = [
  'Operates hotel, villa, resort, or furniture/bedding retail in Sri Lanka?',
  'Mentions eco-friendly, organic, or natural latex bedding?',
  'Business model (Hotel / Villa / Furniture Store / Mattress Retailer)',
  'Scale & tier (room count, branches, or luxury positioning)',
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

function existingBadge(customerType?: string | null): {
  label: string;
  tone: 'success' | 'info' | 'warning';
} {
  if (customerType === 'CURRENT') {
    return { label: 'Already Current Customer', tone: 'success' };
  }
  if (customerType === 'SAMPLE') {
    return { label: 'Already Sample Customer', tone: 'info' };
  }
  return { label: 'Already Prospect in CRM', tone: 'warning' };
}

export const AiProspectingPage: React.FC = () => {
  const { user, division } = useAuth();
  const canEditCompanies = canAccess(user, 'companies', 'EDIT');
  const canEditContacts = canAccess(user, 'people', 'EDIT');
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [prompt, setPrompt] = useState('');
  const [lookalikeIds, setLookalikeIds] = useState<number[]>([]);
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const [criteriaItems, setCriteriaItems] = useState<Array<{ question: string; enabled: boolean }>>(
    () =>
      (division === 7 ? DEFAULT_RETAIL_CRITERIA : DEFAULT_EXPORT_CRITERIA).map((q) => ({
        question: q,
        enabled: true,
      })),
  );
  const [customCriterion, setCustomCriterion] = useState('');
  const [country, setCountry] = useState('');
  const [count, setCount] = useState<number>(8);
  const [excludeExisting, setExcludeExisting] = useState(true);
  const [skipSeen, setSkipSeen] = useState(true);
  const [seenHistoryCount, setSeenHistoryCount] = useState<number>(0);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [replacingIdx, setReplacingIdx] = useState<Record<number, boolean>>({});
  const [sessionExcludedNames, setSessionExcludedNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchSummary, setSearchSummary] = useState<string | null>(null);
  const [prospects, setProspects] = useState<AiProspect[]>([]);
  const [sources, setSources] = useState<Array<{ title: string; url: string }>>([]);

  const { data: companyOptionsRaw = [] } = useQuery({
    queryKey: ['companies-options-lookalike', division],
    queryFn: async () =>
      (await api.get(`/companies/options${division ? `?division=${division}` : ''}`)).data,
  });

  const lookalikeOptions = useMemo(() => {
    const rank = (t?: string) => (t === 'CURRENT' ? 0 : t === 'SAMPLE' ? 1 : 2);
    return [...(companyOptionsRaw as any[])]
      .filter((c) => !lookalikeIds.includes(Number(c.id)))
      .sort((a, b) => rank(a.customer_type) - rank(b.customer_type))
      .map((c) => ({
        value: String(c.id),
        label: `${c.name}${c.country ? ` (${c.country})` : ''}${c.customer_type === 'CURRENT' ? ' · Current' : c.customer_type === 'SAMPLE' ? ' · Sample' : ''}`,
      }));
  }, [companyOptionsRaw, lookalikeIds]);

  const selectedLookalikes = useMemo(() => {
    const map = new Map((companyOptionsRaw as any[]).map((c) => [Number(c.id), c]));
    return lookalikeIds.map((id) => map.get(id)).filter(Boolean);
  }, [companyOptionsRaw, lookalikeIds]);

  const presetQueries = division === 7 ? RETAIL_PRESET_QUERIES : EXPORT_PRESET_QUERIES;
  const selectedCriteria = useMemo(
    () => criteriaItems.filter((c) => c.enabled).map((c) => c.question),
    [criteriaItems],
  );

  React.useEffect(() => {
    setCriteriaItems(
      (division === 7 ? DEFAULT_RETAIL_CRITERIA : DEFAULT_EXPORT_CRITERIA).map((q) => ({
        question: q,
        enabled: true,
      })),
    );
  }, [division]);

  const handleAddCustomCriterion = () => {
    const clean = customCriterion.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 160);
    if (!clean || criteriaItems.length >= 6) return;
    if (criteriaItems.some((c) => c.question.toLowerCase() === clean.toLowerCase())) {
      setCustomCriterion('');
      return;
    }
    setCriteriaItems((prev) => [...prev, { question: clean, enabled: true }]);
    setCustomCriterion('');
  };

  // Post-search client filters & sorting
  const [resultFilterText, setResultFilterText] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');
  const [crmFilter, setCrmFilter] = useState<'ALL' | 'NEW' | 'EXISTING'>('ALL');
  const [sortBy, setSortBy] = useState<'score' | 'name'>('score');

  const [selectedIdx, setSelectedIdx] = useState<Record<number, boolean>>({});
  const [addingIdx, setAddingIdx] = useState<Record<number, boolean>>({});
  const [bulkAdding, setBulkAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [openDraftIdx, setOpenDraftIdx] = useState<Record<number, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Deep-Dive SlideOverDrawer state + in-memory cache
  const [drawerProspect, setDrawerProspect] = useState<{ idx: number; prospect: AiProspect } | null>(
    null,
  );
  const [deepDiveLoading, setDeepDiveLoading] = useState(false);
  const [deepDiveError, setDeepDiveError] = useState<string | null>(null);
  const [deepDiveCache, setDeepDiveCache] = useState<Record<string, DeepDiveResult>>({});
  const [drawerDraftChannel, setDrawerDraftChannel] = useState<'email' | 'whatsapp'>('email');
  const [findingContacts, setFindingContacts] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [contactsCache, setContactsCache] = useState<Record<string, DiscoveredContact[]>>({});
  const [savingContactKey, setSavingContactKey] = useState<string | null>(null);
  const [savedContactKeys, setSavedContactKeys] = useState<Record<string, boolean>>({});

  const runSearch = async (overridePrompt?: string, freshBatch = false) => {
    const q = (overridePrompt !== undefined ? overridePrompt : prompt).trim();
    if (!q && lookalikeIds.length === 0) return;
    if (overridePrompt !== undefined) setPrompt(overridePrompt);

    const currentNames = freshBatch ? prospects.map((p) => p.name).filter(Boolean) : [];
    const excludeNames = freshBatch
      ? Array.from(new Set([...sessionExcludedNames, ...currentNames]))
      : [];

    setLoading(true);
    setError(null);
    setSelectedIdx({});
    setOpenDraftIdx({});
    setCopiedKey(null);
    setResultFilterText('');
    setTierFilter('ALL');
    setCrmFilter('ALL');

    try {
      const res = await api.post('/companies/ai-prospects/search', {
        prompt: q || undefined,
        lookalikeCompanyIds: lookalikeIds.length > 0 ? lookalikeIds : undefined,
        division: division || undefined,
        qualifyingQuestions: selectedCriteria,
        country: country.trim() || undefined,
        count,
        excludeExisting,
        skipSeen: freshBatch ? true : skipSeen,
        excludeNames: excludeNames.length > 0 ? excludeNames : undefined,
      });
      setSearchSummary(res.data?.search_summary || null);
      setProspects(res.data?.prospects || []);
      setSources(res.data?.sources || []);
      setSeenHistoryCount(Number(res.data?.seen_history_count || 0));
      if (freshBatch) {
        setSessionExcludedNames(excludeNames);
      }
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Failed to search prospects with Gemini AI. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const replaceProspect = async (idx: number, p: AiProspect) => {
    const q = prompt.trim();
    if ((!q && lookalikeIds.length === 0) || replacingIdx[idx] || loading) return;

    setReplacingIdx((prev) => ({ ...prev, [idx]: true }));
    setError(null);

    try {
      await api
        .post('/companies/ai-prospects/dismiss', {
          name: p.name,
          email_domain: p.email_domain,
        })
        .catch(() => {});

      const excludeNames = Array.from(
        new Set([...sessionExcludedNames, ...prospects.map((item) => item.name).filter(Boolean), p.name]),
      );

      const res = await api.post('/companies/ai-prospects/search', {
        prompt: q || undefined,
        lookalikeCompanyIds: lookalikeIds.length > 0 ? lookalikeIds : undefined,
        division: division || undefined,
        qualifyingQuestions: selectedCriteria,
        country: country.trim() || undefined,
        count: 1,
        excludeExisting,
        skipSeen: true,
        excludeNames,
      });

      const replacement = Array.isArray(res.data?.prospects) ? res.data.prospects[0] : null;
      setSeenHistoryCount(Number(res.data?.seen_history_count || seenHistoryCount));
      setSessionExcludedNames(excludeNames);

      if (replacement) {
        setProspects((prev) => prev.map((item, i) => (i === idx ? replacement : item)));
      } else {
        setProspects((prev) => prev.filter((_, i) => i !== idx));
        setError('No additional unique prospect found for that slot — try broadening your prompt.');
      }
    } catch (err: any) {
      setError(
        err?.response?.data?.message || 'Failed to replace prospect. Please try again.',
      );
    } finally {
      setReplacingIdx((prev) => {
        const next = { ...prev };
        delete next[idx];
        return next;
      });
    }
  };

  const handleClearHistory = async () => {
    if (clearingHistory) return;
    setClearingHistory(true);
    try {
      await api.delete('/companies/ai-prospects/history');
      setSeenHistoryCount(0);
      setSessionExcludedNames([]);
    } catch {
      setError('Failed to clear remembered prospect history.');
    } finally {
      setClearingHistory(false);
    }
  };

  const openDeepDive = async (idx: number, prospect: AiProspect, forceRefresh = false) => {
    setDrawerProspect({ idx, prospect });
    setDeepDiveError(null);
    const cacheKey = `${prospect.name.toLowerCase()}::${prospect.website || ''}`;
    if (!forceRefresh && deepDiveCache[cacheKey]) {
      return;
    }
    setDeepDiveLoading(true);
    try {
      const res = await api.post('/companies/ai-prospects/deep-dive', {
        name: prospect.name,
        website: prospect.website || undefined,
        country: prospect.country || undefined,
        summary: prospect.summary || undefined,
        qualifyingQuestions: selectedCriteria,
        division: division || undefined,
      });
      setDeepDiveCache((prev) => ({ ...prev, [cacheKey]: res.data }));
    } catch (err: any) {
      setDeepDiveError(
        err?.response?.data?.message || 'Failed to run deep-dive research. Please try again.',
      );
    } finally {
      setDeepDiveLoading(false);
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
      const updatedFields = {
        already_in_crm: true,
        existing_company_id: newId || prospect.existing_company_id,
        existing_customer_type: 'POTENTIAL',
      };
      setProspects((prev) => prev.map((p, i) => (i === idx ? { ...p, ...updatedFields } : p)));
      setDrawerProspect((prev) =>
        prev && prev.idx === idx
          ? { ...prev, prospect: { ...prev.prospect, ...updatedFields } }
          : prev,
      );
      setSelectedIdx((prev) => ({ ...prev, [idx]: false }));
      qc.invalidateQueries({ queryKey: ['companies'] });
    } catch (err: any) {
      setError(err?.response?.data?.message || `Could not add "${prospect.name}" to CRM.`);
    } finally {
      setAddingIdx((prev) => ({ ...prev, [idx]: false }));
    }
  };

  const indexedProspects = useMemo(() => {
    const q = resultFilterText.trim().toLowerCase();
    const list = prospects
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => {
        if (tierFilter !== 'ALL' && p.icp_tier !== tierFilter) return false;
        if (crmFilter === 'NEW' && p.already_in_crm) return false;
        if (crmFilter === 'EXISTING' && !p.already_in_crm) return false;
        if (q) {
          const hay = `${p.name} ${p.country || ''} ${p.city || ''} ${p.business_type} ${p.summary}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    if (sortBy === 'name') {
      list.sort((a, b) => a.p.name.localeCompare(b.p.name));
    } else {
      list.sort((a, b) => (b.p.icp_score || 0) - (a.p.icp_score || 0));
    }
    return list;
  }, [prospects, resultFilterText, tierFilter, crmFilter, sortBy]);

  const kpiStats = useMemo(() => {
    const total = prospects.length;
    const highFit = prospects.filter((p) => p.icp_tier === 'HIGH').length;
    const inCrm = prospects.filter((p) => p.already_in_crm).length;
    const newLeads = total - inCrm;
    return { total, highFit, newLeads, inCrm };
  }, [prospects]);

  const selectedIndices = Object.entries(selectedIdx)
    .filter(([idxStr, checked]) => checked && !prospects[Number(idxStr)]?.already_in_crm)
    .map(([idxStr]) => Number(idxStr));

  const selectableNewVisible = indexedProspects.filter(({ p }) => !p.already_in_crm);
  const allVisibleNewSelected =
    selectableNewVisible.length > 0 &&
    selectableNewVisible.every(({ idx }) => Boolean(selectedIdx[idx]));

  const toggleSelectAllNew = () => {
    if (allVisibleNewSelected) {
      const next = { ...selectedIdx };
      selectableNewVisible.forEach(({ idx }) => {
        next[idx] = false;
      });
      setSelectedIdx(next);
    } else {
      const next = { ...selectedIdx };
      selectableNewVisible.forEach(({ idx }) => {
        next[idx] = true;
      });
      setSelectedIdx(next);
    }
  };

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

  const handleExportExcel = async () => {
    const toExport =
      selectedIndices.length > 0
        ? selectedIndices.map((i) => prospects[i]).filter(Boolean)
        : indexedProspects.map(({ p }) => p);
    if (toExport.length === 0) return;

    setExporting(true);
    try {
      const res = await api.post(
        '/companies/ai-prospects/export',
        { prospects: toExport, searchPrompt: prompt },
        { responseType: 'blob' },
      );
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `Earthfoam_AI_Prospects_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError('Failed to export prospects to Excel.');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const activeDeepDiveKey = drawerProspect
    ? `${drawerProspect.prospect.name.toLowerCase()}::${drawerProspect.prospect.website || ''}`
    : '';
  const activeDeepDive = activeDeepDiveKey ? deepDiveCache[activeDeepDiveKey] : undefined;
  const activeDiscoveredContacts = activeDeepDiveKey ? contactsCache[activeDeepDiveKey] : undefined;

  const handleFindContactsForDrawer = async () => {
    if (!drawerProspect || !activeDeepDiveKey) return;
    setFindingContacts(true);
    setContactsError(null);
    try {
      const p = drawerProspect.prospect;
      const res = await api.post('/companies/ai-prospects/find-contacts', {
        companyId: p.existing_company_id || undefined,
        name: p.name,
        website: p.website || undefined,
        country: p.country || undefined,
      });
      setContactsCache((prev) => ({
        ...prev,
        [activeDeepDiveKey]: res.data?.contacts || [],
      }));
    } catch (err: any) {
      setContactsError(
        err?.response?.data?.message || 'Failed to find public contacts for this company.',
      );
    } finally {
      setFindingContacts(false);
    }
  };

  const handleSaveDiscoveredContact = async (
    companyId: number,
    c: DiscoveredContact,
    key: string,
  ) => {
    if (!c.email && !c.phone) return;
    setSavingContactKey(key);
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
      setSavedContactKeys((prev) => ({ ...prev, [key]: true }));
      qc.invalidateQueries({ queryKey: ['company-detail', companyId] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    } catch (err: any) {
      setContactsError(err?.response?.data?.message || 'Failed to save contact to CRM.');
    } finally {
      setSavingContactKey(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-extrabold text-ink flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-brand-text" />
          AI Prospecting
        </h1>
        <p className="text-xs text-muted mt-0.5">
          Discover B2B mattress, bedding &amp; foam buyers worldwide using live Google Search +
          Gemini ICP scoring.
        </p>
      </div>

      {/* Search Card */}
      <Card className="p-3.5 space-y-2.5">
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

            <div className="flex items-center gap-2 flex-wrap">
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
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={loading || (!prompt.trim() && lookalikeIds.length === 0)}
              >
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

          {/* Lookalike Customer Selector + Preset ICP Chips */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-muted shrink-0">
                Lookalike from Customer (optional, up to 3):
              </span>
              <SearchSelect
                size="sm"
                value=""
                onChange={(val) => {
                  const id = Number(val);
                  if (id && lookalikeIds.length < 3 && !lookalikeIds.includes(id)) {
                    setLookalikeIds((prev) => [...prev, id]);
                  }
                }}
                options={lookalikeOptions}
                placeholder={
                  lookalikeIds.length >= 3
                    ? 'Max 3 reference customers selected'
                    : 'Pick a current/sample customer...'
                }
                className="w-64"
              />
              {selectedLookalikes.map((c: any) => (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand-bg text-brand-text text-[11px] font-semibold"
                >
                  <span>{c.name}</span>
                  <button
                    type="button"
                    onClick={() => setLookalikeIds((prev) => prev.filter((x) => x !== Number(c.id)))}
                    className="hover:opacity-75"
                    title="Remove reference customer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-muted">Try:</span>
              {presetQueries.map((preset) => (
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

            <div className="flex items-center gap-4 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-body cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={excludeExisting}
                  onChange={(e) => setExcludeExisting(e.target.checked)}
                  className="rounded border-border"
                />
                Exclude existing CRM customers &amp; prospects
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-body cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={skipSeen}
                  onChange={(e) => setSkipSeen(e.target.checked)}
                  className="rounded border-border"
                />
                Skip previously shown leads
              </label>

              {seenHistoryCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                  <span>({seenHistoryCount} remembered)</span>
                  <button
                    type="button"
                    disabled={clearingHistory}
                    onClick={handleClearHistory}
                    className="font-semibold text-brand-text hover:underline disabled:opacity-50"
                  >
                    {clearingHistory ? 'Clearing...' : 'Clear history'}
                  </button>
                </span>
              ) : null}

              <button
                type="button"
                onClick={() => setCriteriaOpen((v) => !v)}
                className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full border text-[11px] font-semibold transition-colors ${
                  criteriaOpen
                    ? 'bg-brand-bg border-brand text-brand-text'
                    : 'bg-surface-subtle border-border text-body hover:text-ink'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                Qualifying Criteria ({selectedCriteria.length})
              </button>
            </div>

            {criteriaOpen ? (
              <div className="p-2.5 rounded-lg bg-surface-subtle border border-border-subtle space-y-2 text-[11px]">
                <div className="font-bold text-ink">
                  Tick/untick criteria to prioritize during Search &amp; check in Deep Dive (max 6):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {criteriaItems.map((item, idx) => (
                    <label
                      key={idx}
                      className="flex items-center gap-2 text-body cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={() =>
                          setCriteriaItems((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, enabled: !c.enabled } : c)),
                          )
                        }
                        className="rounded border-border"
                      />
                      <span>{item.question}</span>
                    </label>
                  ))}
                </div>
                {criteriaItems.length < 6 ? (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <input
                      value={customCriterion}
                      onChange={(e) => setCustomCriterion(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomCriterion();
                        }
                      }}
                      placeholder="Add custom qualifying question (e.g. Do they offer private-label mattresses?)"
                      className="flex-1 h-7 rounded-md border border-border bg-white px-2 text-[11px]"
                    />
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      onClick={handleAddCustomCriterion}
                      disabled={!customCriterion.trim()}
                    >
                      <Plus className="w-3 h-3" />
                      Add
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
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
          {/* KPI & Filter Toolbar */}
          <Card className="p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <StatusChip label={`${kpiStats.total} Found`} tone="neutral" />
                <StatusChip label={`${kpiStats.highFit} High Fit`} tone="success" />
                <StatusChip label={`${kpiStats.newLeads} New Leads`} tone="info" />
                {kpiStats.inCrm > 0 ? (
                  <StatusChip label={`${kpiStats.inCrm} Already in CRM`} tone="warning" />
                ) : null}
                {searchSummary ? (
                  <span className="text-[11px] text-muted">{searchSummary}</span>
                ) : null}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  variant="outlined"
                  size="sm"
                  onClick={() => runSearch(undefined, true)}
                  disabled={loading || (!prompt.trim() && lookalikeIds.length === 0)}
                  title="Skip all currently shown and previously seen leads and generate a fresh batch"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Find Fresh Batch
                </Button>
                {canEditCompanies && selectedIndices.length > 0 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleBulkAdd}
                    disabled={bulkAdding}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {bulkAdding
                      ? 'Adding...'
                      : `Add ${selectedIndices.length} Selected to CRM`}
                  </Button>
                ) : null}
                <Button
                  variant="outlined"
                  size="sm"
                  onClick={handleExportExcel}
                  disabled={exporting || indexedProspects.length === 0}
                >
                  <Download className="w-3.5 h-3.5" />
                  {exporting
                    ? 'Exporting...'
                    : selectedIndices.length > 0
                      ? `Export Selected (${selectedIndices.length})`
                      : 'Export Excel (.xlsx)'}
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-border-subtle">
              <div className="flex items-center gap-2 flex-wrap">
                {canEditCompanies && selectableNewVisible.length > 0 ? (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-body cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allVisibleNewSelected}
                      onChange={toggleSelectAllNew}
                      className="rounded border-border"
                    />
                    Select all new ({selectableNewVisible.length})
                  </label>
                ) : null}

                <input
                  value={resultFilterText}
                  onChange={(e) => setResultFilterText(e.target.value)}
                  placeholder="Filter results..."
                  className="h-7 w-44 rounded-lg border border-border px-2.5 text-[11px] bg-white focus:outline-none focus:border-brand"
                />

                <div className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-[11px]">
                  {(['ALL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTierFilter(t)}
                      className={`px-2 py-0.5 rounded-md font-semibold ${
                        tierFilter === t ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {t === 'ALL' ? 'All Fit' : t.charAt(0) + t.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>

                <div className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-[11px]">
                  {[
                    { id: 'ALL', label: 'All' },
                    { id: 'NEW', label: 'New Only' },
                    { id: 'EXISTING', label: 'In CRM' },
                  ].map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCrmFilter(c.id as any)}
                      className={`px-2 py-0.5 rounded-md font-semibold ${
                        crmFilter === c.id
                          ? 'bg-white text-ink shadow-sm'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'score' | 'name')}
                aria-label="Sort prospects"
                className="h-7 rounded-lg border border-border px-2 text-[11px] font-semibold bg-white"
              >
                <option value="score">Sort: ICP Score (High → Low)</option>
                <option value="name">Sort: Company Name (A → Z)</option>
              </select>
            </div>
          </Card>

          <div className="space-y-2.5">
            {indexedProspects.map(({ p, idx }) => {
              const isDraftOpen = Boolean(openDraftIdx[idx]);
              const isAdding = Boolean(addingIdx[idx]);
              const crmBadge = p.already_in_crm ? existingBadge(p.existing_customer_type) : null;

              return (
                <Card
                  key={`${p.name}-${idx}`}
                  className={`p-3.5 space-y-2 ${
                    p.already_in_crm ? 'border-l-4 border-l-[#D97706]' : ''
                  }`}
                >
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
                          <button
                            type="button"
                            onClick={() => openDeepDive(idx, p)}
                            className="text-sm font-extrabold text-ink hover:text-brand-text text-left"
                          >
                            {p.name}
                          </button>
                          <StatusChip
                            label={`${p.icp_tier === 'HIGH' ? 'High Fit' : p.icp_tier === 'LOW' ? 'Low Fit' : 'Medium Fit'} · ${p.icp_score}/100`}
                            tone={tierTone(p.icp_tier)}
                          />
                          <StatusChip label={p.business_type} tone="neutral" />
                          {crmBadge ? (
                            <StatusChip label={crmBadge.label} tone={crmBadge.tone} />
                          ) : null}
                        </div>

                        <div className="flex items-center gap-3 flex-wrap text-[11px] text-muted">
                          {p.country || p.city ? (
                            <span className="inline-flex items-center gap-1">
                              <Globe className="w-3 h-3" />
                              {[p.city, p.country].filter(Boolean).join(', ')}
                            </span>
                          ) : null}
                          {safeHttpUrl(p.website) ? (
                            <a
                              href={safeHttpUrl(p.website)!}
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
                          {safeHttpUrl(p.source_url) ? (
                            <a
                              href={safeHttpUrl(p.source_url)!}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-muted hover:text-brand-text hover:underline"
                              title={safeHttpUrl(p.source_url)!}
                            >
                              <span>Source: {p.source_title || 'Web'}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={Boolean(replacingIdx[idx]) || loading}
                        onClick={() => replaceProspect(idx, p)}
                        title="Dismiss this lead and fetch a fresh replacement"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${replacingIdx[idx] ? 'animate-spin' : ''}`}
                        />
                        {replacingIdx[idx] ? 'Replacing...' : 'Replace'}
                      </Button>

                      <Button
                        variant="outlined"
                        size="sm"
                        onClick={() => openDeepDive(idx, p)}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Deep Dive
                      </Button>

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
                          Open in CRM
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
                          onClick={() => handleCopyText(`card-${idx}`, p.suggested_outreach)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-subtle border border-border text-[11px] font-semibold text-ink hover:bg-surface-muted"
                        >
                          {copiedKey === `card-${idx}` ? (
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
              <span className="font-semibold">Grounded Web Sources:</span>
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

      {/* Prospect Deep-Dive SlideOverDrawer */}
      <SlideOverDrawer
        open={Boolean(drawerProspect)}
        onClose={() => setDrawerProspect(null)}
        title={drawerProspect?.prospect.name || 'Prospect Deep Dive'}
        subtitle={
          drawerProspect
            ? [
                drawerProspect.prospect.business_type,
                [drawerProspect.prospect.city, drawerProspect.prospect.country]
                  .filter(Boolean)
                  .join(', '),
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        headerActions={
          drawerProspect ? (
            <div className="flex items-center gap-1.5">
              <Button
                variant="outlined"
                size="sm"
                onClick={handleFindContactsForDrawer}
                disabled={findingContacts}
              >
                <Users className="w-3.5 h-3.5" />
                {findingContacts ? 'Finding Contacts...' : 'Find Key Contacts'}
              </Button>
              <Button
                variant="outlined"
                size="sm"
                onClick={() => openDeepDive(drawerProspect.idx, drawerProspect.prospect, true)}
                disabled={deepDiveLoading}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${deepDiveLoading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              {drawerProspect.prospect.already_in_crm ? (
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() =>
                    navigate(
                      drawerProspect.prospect.existing_company_id
                        ? `/companies?open=${drawerProspect.prospect.existing_company_id}`
                        : '/companies',
                    )
                  }
                >
                  Open in CRM
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              ) : canEditCompanies ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => addProspectToCrm(drawerProspect.idx, drawerProspect.prospect)}
                  disabled={Boolean(addingIdx[drawerProspect.idx])}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingIdx[drawerProspect.idx] ? 'Adding...' : 'Add to CRM'}
                </Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {drawerProspect ? (
          <div className="space-y-4">
            {/* Quick Metadata */}
            <div className="flex items-center gap-2 flex-wrap">
              <StatusChip
                label={`${drawerProspect.prospect.icp_tier} Fit · ${drawerProspect.prospect.icp_score}/100`}
                tone={tierTone(drawerProspect.prospect.icp_tier)}
              />
              {drawerProspect.prospect.already_in_crm ? (
                <StatusChip
                  label={existingBadge(drawerProspect.prospect.existing_customer_type).label}
                  tone={existingBadge(drawerProspect.prospect.existing_customer_type).tone}
                />
              ) : null}
              {drawerProspect.prospect.website ? (
                <a
                  href={
                    drawerProspect.prospect.website.startsWith('http')
                      ? drawerProspect.prospect.website
                      : `https://${drawerProspect.prospect.website}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-text hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {drawerProspect.prospect.website}
                </a>
              ) : null}
            </div>

            {deepDiveError ? (
              <div className="p-2.5 rounded-lg bg-[#FDE8E7] text-[#B42318] text-xs font-semibold">
                {deepDiveError}
              </div>
            ) : null}

            {contactsError ? (
              <div className="p-2.5 rounded-lg bg-[#FDE8E7] text-[#B42318] text-xs font-semibold">
                {contactsError}
              </div>
            ) : null}

            {activeDiscoveredContacts !== undefined ? (
              <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-ink flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-brand-text" />
                    Public Key Contacts ({activeDiscoveredContacts.length})
                  </span>
                  {!drawerProspect.prospect.existing_company_id ? (
                    <span className="text-[10px] text-muted">
                      Click “Add to CRM” above to save contacts to this account
                    </span>
                  ) : null}
                </div>
                {activeDiscoveredContacts.length === 0 ? (
                  <p className="text-[11px] text-muted">
                    No publicly listed decision-makers or procurement emails were found.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {activeDiscoveredContacts.map((c, idx) => {
                      const li = safeHttpUrl(c.linkedin);
                      const src = safeHttpUrl(c.source_url);
                      const compId = drawerProspect.prospect.existing_company_id;
                      const cKey = `${activeDeepDiveKey}::${idx}`;
                      const canSave = Boolean(compId && canEditContacts && (c.email || c.phone));
                      return (
                        <div
                          key={idx}
                          className="p-2 rounded-lg bg-surface-subtle border border-border-subtle flex items-start justify-between gap-2 flex-wrap text-[11px]"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-bold text-ink flex items-center gap-1.5 flex-wrap">
                              <span>{c.full_name}</span>
                              {c.title ? (
                                <span className="font-normal text-muted">· {c.title}</span>
                              ) : null}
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
                          {canSave && compId ? (
                            <Button
                              variant={savedContactKeys[cKey] ? 'outlined' : 'tonal'}
                              size="sm"
                              disabled={Boolean(savingContactKey === cKey || savedContactKeys[cKey])}
                              onClick={() => handleSaveDiscoveredContact(compId, c, cKey)}
                            >
                              {savedContactKeys[cKey] ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  Saved
                                </>
                              ) : savingContactKey === cKey ? (
                                'Saving...'
                              ) : (
                                <>
                                  <Plus className="w-3 h-3" />
                                  Save to CRM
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

            {deepDiveLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full rounded-xl" />
                <Skeleton className="h-16 w-full rounded-xl" />
                <Skeleton className="h-24 w-full rounded-xl" />
                <Skeleton className="h-20 w-full rounded-xl" />
              </div>
            ) : activeDeepDive?.deep_dive ? (
              <div className="space-y-3.5 text-xs">
                {/* Overview */}
                <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle space-y-1">
                  <div className="text-[11px] font-extrabold text-ink uppercase tracking-wider">
                    Company Overview
                  </div>
                  <p className="text-body leading-relaxed">
                    {activeDeepDive.deep_dive.company_overview}
                  </p>
                  {activeDeepDive.deep_dive.target_audience ? (
                    <p className="text-[11px] text-muted pt-1">
                      <span className="font-bold text-ink">Target Audience:</span>{' '}
                      {activeDeepDive.deep_dive.target_audience}
                    </p>
                  ) : null}
                </div>

                {/* Earthfoam Qualifying Checklist */}
                {activeDeepDive.deep_dive.qualifying_answers &&
                activeDeepDive.deep_dive.qualifying_answers.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeDeepDive.deep_dive.qualifying_answers.map((qa, i) => {
                      const ev = safeHttpUrl(qa.evidence_url);
                      return (
                        <div
                          key={i}
                          className="p-2.5 rounded-xl bg-white border border-border-subtle space-y-1 text-[11px]"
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

                {/* Vision & Mission */}
                <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-1">
                  <div className="text-[11px] font-extrabold text-ink flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-brand-text" />
                    Vision, Mission &amp; Brand Ethos
                  </div>
                  <p className="text-body leading-relaxed">
                    {activeDeepDive.deep_dive.vision_mission}
                  </p>
                </div>

                {/* Recent News */}
                <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-2">
                  <div className="text-[11px] font-extrabold text-ink flex items-center gap-1.5">
                    <Newspaper className="w-3.5 h-3.5 text-brand-text" />
                    Recent News &amp; Developments
                  </div>
                  {activeDeepDive.deep_dive.recent_news?.length > 0 ? (
                    <div className="space-y-2">
                      {activeDeepDive.deep_dive.recent_news.map((n, i) => (
                        <div
                          key={i}
                          className="p-2 rounded-lg bg-surface-subtle border border-border-subtle space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-ink">{n.headline}</span>
                            {n.date ? (
                              <span className="text-[10px] text-muted shrink-0">{n.date}</span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-body leading-snug">{n.summary}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted">
                      No major recent press releases or news articles found.
                    </p>
                  )}
                </div>

                {/* Marketing Hooks */}
                {activeDeepDive.deep_dive.marketing_hooks?.length > 0 ? (
                  <div className="p-3 rounded-xl bg-brand-soft/40 border border-brand/30 space-y-1.5">
                    <div className="text-[11px] font-extrabold text-ink flex items-center gap-1.5">
                      <Megaphone className="w-3.5 h-3.5 text-brand-text" />
                      Marketing &amp; Sales Talking Points
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-body leading-snug">
                      {activeDeepDive.deep_dive.marketing_hooks.map((hook, i) => (
                        <li key={i}>{hook}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {/* Products & Certifications + Decision Makers */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeDeepDive.deep_dive.products_and_certifications?.length > 0 ? (
                    <div className="p-2.5 rounded-xl bg-white border border-border-subtle space-y-1.5">
                      <div className="text-[11px] font-extrabold text-ink flex items-center gap-1">
                        <Award className="w-3.5 h-3.5 text-brand-text" />
                        Products &amp; Certifications
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {activeDeepDive.deep_dive.products_and_certifications.map((item, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full bg-surface-muted text-[10px] font-semibold text-body"
                          >
                            {item}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {activeDeepDive.deep_dive.decision_maker_roles?.length > 0 ? (
                    <div className="p-2.5 rounded-xl bg-white border border-border-subtle space-y-1.5">
                      <div className="text-[11px] font-extrabold text-ink flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-brand-text" />
                        Target Decision Makers
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {activeDeepDive.deep_dive.decision_maker_roles.map((role, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full bg-brand-bg text-[10px] font-semibold text-brand-text"
                          >
                            {role}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Pitch Strategy */}
                {activeDeepDive.deep_dive.earthfoam_pitch_strategy ? (
                  <div className="p-3 rounded-xl bg-white border border-border-subtle space-y-1">
                    <div className="text-[11px] font-extrabold text-ink">
                      Earthfoam Pitch Strategy
                    </div>
                    <p className="text-body leading-relaxed">
                      {activeDeepDive.deep_dive.earthfoam_pitch_strategy}
                    </p>
                  </div>
                ) : null}

                {/* Tailored Outreach Draft (Email + WhatsApp) */}
                {(activeDeepDive.deep_dive.cold_outreach_draft ||
                  activeDeepDive.deep_dive.whatsapp_outreach_draft) ? (
                  <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="inline-flex items-center rounded-lg border border-border bg-white p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setDrawerDraftChannel('email')}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                            drawerDraftChannel === 'email'
                              ? 'bg-brand-bg text-brand-text'
                              : 'text-muted'
                          }`}
                        >
                          <Mail className="w-3 h-3" />
                          Email Draft
                        </button>
                        <button
                          type="button"
                          onClick={() => setDrawerDraftChannel('whatsapp')}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                            drawerDraftChannel === 'whatsapp'
                              ? 'bg-[#DCFCE7] text-[#067647]'
                              : 'text-muted'
                          }`}
                        >
                          <MessageCircle className="w-3 h-3" />
                          WhatsApp Draft
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {drawerDraftChannel === 'email' &&
                        activeDeepDive.deep_dive.cold_outreach_draft ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  'drawer-draft',
                                  `${activeDeepDive.deep_dive.suggested_subject ? `Subject: ${activeDeepDive.deep_dive.suggested_subject}\n\n` : ''}${activeDeepDive.deep_dive.cold_outreach_draft}`,
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-border text-[11px] font-semibold text-ink hover:bg-surface-muted"
                            >
                              {copiedKey === 'drawer-draft' ? (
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
                            <a
                              href={`mailto:${encodeURIComponent(
                                drawerProspect.prospect.public_email || '',
                              )}?subject=${encodeURIComponent(
                                activeDeepDive.deep_dive.suggested_subject ||
                                  `Earthfoam Natural Latex — ${drawerProspect.prospect.name}`,
                              )}&body=${encodeURIComponent(
                                activeDeepDive.deep_dive.cold_outreach_draft,
                              )}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-bg text-brand-text text-[11px] font-semibold hover:opacity-90"
                            >
                              <Mail className="w-3 h-3" />
                              Open Email
                            </a>
                          </>
                        ) : drawerDraftChannel === 'whatsapp' &&
                          activeDeepDive.deep_dive.whatsapp_outreach_draft ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  'drawer-wa',
                                  activeDeepDive.deep_dive.whatsapp_outreach_draft!,
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-border text-[11px] font-semibold text-ink hover:bg-surface-muted"
                            >
                              {copiedKey === 'drawer-wa' ? (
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
                              href={`https://wa.me/?text=${encodeURIComponent(
                                activeDeepDive.deep_dive.whatsapp_outreach_draft,
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#067647] text-[11px] font-semibold hover:opacity-90"
                            >
                              <MessageCircle className="w-3 h-3" />
                              Open WhatsApp
                            </a>
                          </>
                        ) : null}
                      </div>
                    </div>

                    {drawerDraftChannel === 'email' ? (
                      <>
                        {activeDeepDive.deep_dive.suggested_subject ? (
                          <div className="text-[11px] font-bold text-ink">
                            Subject: {activeDeepDive.deep_dive.suggested_subject}
                          </div>
                        ) : null}
                        <pre className="whitespace-pre-wrap font-sans text-xs text-body bg-white rounded-lg p-2.5 border border-border-subtle leading-relaxed">
                          {activeDeepDive.deep_dive.cold_outreach_draft}
                        </pre>
                      </>
                    ) : (
                      <pre className="whitespace-pre-wrap font-sans text-xs text-body bg-white rounded-lg p-2.5 border border-border-subtle leading-relaxed">
                        {activeDeepDive.deep_dive.whatsapp_outreach_draft ||
                          'No WhatsApp draft generated.'}
                      </pre>
                    )}
                  </div>
                ) : null}

                {/* Sources */}
                {activeDeepDive.sources && activeDeepDive.sources.length > 0 ? (
                  <div className="flex items-center gap-2 flex-wrap pt-1 text-[11px] text-muted">
                    <span className="font-semibold">Sources:</span>
                    {activeDeepDive.sources.map((s, i) => (
                      <a
                        key={i}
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
        ) : null}
      </SlideOverDrawer>
    </div>
  );
};
