import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, BookmarkPlus, Check, Copy, Download, Edit3, Image as ImageIcon, Mail, Paperclip, Search, Send, Sparkles, Trash2, Users, X } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import { Button, Card, Modal, MultiSearchSelect, RichTextEditor, SlideOverDrawer, StatusChip } from '@/components/ui';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { GreetingCardStudio } from '@/components/GreetingCardStudio';
import { GreetingTextChat } from '@/components/GreetingTextChat';
import { BccBatchPanel } from '@/components/BccBatchPanel';

export const CampaignsPage: React.FC = () => {
  const { division, user } = useAuth();
  const canEditCampaigns = canAccess(user, 'campaigns', 'EDIT');
  const canFullCampaigns = canAccess(user, 'campaigns', 'FULL');
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();

  const splitParam = (k: string) =>
    (searchParams.get(k) || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const [selectedRegions, setSelectedRegions] = useState<string[]>(() => splitParam('region'));
  const [selectedCountries, setSelectedCountries] = useState<string[]>(() => splitParam('country'));
  const [selectedTypes, setSelectedTypes] = useState<string[]>(() => splitParam('type'));
  const [contactScope, setContactScope] = useState<'ALL' | 'PRIMARY_ONLY' | 'ROLES'>('ALL');
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [subject, setSubject] = useState(() => searchParams.get('subject') || '');
  const [bodyHtml, setBodyHtml] = useState(
    '<p>Dear {{first_name}},</p><p>Warm greetings from Earthfoam!</p>',
  );
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [confirmLogOpen, setConfirmLogOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState('Product Launch');
  const [sending, setSending] = useState(false);
  const [sendMsg, setSendMsg] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [sigOpen, setSigOpen] = useState(false);
  const [sigHtml, setSigHtml] = useState(user?.signature_html || '');
  const [sigSaving, setSigSaving] = useState(false);
  const [excludedEmails, setExcludedEmails] = useState<Set<string>>(() => new Set());
  const [recipientSearch, setRecipientSearch] = useState('');
  const [bccDelimiter, setBccDelimiter] = useState<',' | ';'>(',');
  const [copiedBcc, setCopiedBcc] = useState(false);

  // Clean 3-tab workspace & drawers
  type CampaignTab = 'audience' | 'compose' | 'history';
  const [activeTab, setActiveTab] = useState<CampaignTab>(() =>
    searchParams.get('autoGenerate') === '1' ||
    searchParams.get('event') ||
    searchParams.get('subject')
      ? 'compose'
      : 'audience',
  );
  const [textChatDrawerOpen, setTextChatDrawerOpen] = useState(() =>
    Boolean(searchParams.get('autoGenerate') === '1' || searchParams.get('event')),
  );
  const [cardDrawerOpen, setCardDrawerOpen] = useState(false);

  // Greeting occasion & copy helpers
  const [greetingEvent] = useState(
    () => searchParams.get('event') || searchParams.get('subject') || '',
  );
  const [copiedSubject, setCopiedSubject] = useState(false);
  const [copiedBody, setCopiedBody] = useState(false);

  const htmlToPlainText = (html: string) => {
    const safe = sanitizeHtml(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n');
    const doc = new DOMParser().parseFromString(safe, 'text/html');
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  };

  const handleCopySubject = async () => {
    if (!subject.trim()) return;
    await navigator.clipboard.writeText(subject.trim());
    setCopiedSubject(true);
    setTimeout(() => setCopiedSubject(false), 2000);
  };

  const handleCopyBodyText = async () => {
    const plain = htmlToPlainText(bodyHtml)
      .replace(/\{\{\s*first_name\s*\}\}/gi, 'Valued Partner')
      .replace(/\{\{\s*company_name\s*\}\}/gi, 'your team');
    if (!plain) return;
    await navigator.clipboard.writeText(plain);
    setCopiedBody(true);
    setTimeout(() => setCopiedBody(false), 2000);
  };

  const { data: countries = [] } = useQuery({
    queryKey: ['countries'],
    queryFn: async () => (await api.get('/countries')).data,
  });

  const { data: templates = [] } = useQuery({
    queryKey: ['campaign-templates'],
    queryFn: async () => (await api.get('/campaigns/templates')).data,
  });

  const { data: history = [] } = useQuery({
    queryKey: ['campaign-history'],
    queryFn: async () => (await api.get('/campaigns')).data,
  });

  const regions = useMemo(
    () => Array.from(new Set(countries.map((c: any) => c.region).filter(Boolean))) as string[],
    [countries],
  );

  const filteredCountryOptions = useMemo(() => {
    const list =
      selectedRegions.length > 0
        ? countries.filter((c: any) => selectedRegions.includes(c.region))
        : countries;
    return list.map((c: any) => ({
      value: c.country,
      label: c.country,
      sublabel: c.region,
    }));
  }, [countries, selectedRegions]);

  const regionParam = selectedRegions.join(',');
  const countryParam = selectedCountries.join(',');
  const typeParam = selectedTypes.join(',');
  const roleParam = contactScope === 'ROLES' ? selectedRoles.join(',') : '';

  const { data: preview, isLoading } = useQuery({
    queryKey: ['campaign-preview', division, regionParam, countryParam, typeParam, contactScope, roleParam],
    queryFn: async () =>
      (
        await api.post('/campaigns/preview', {
          division,
          region: regionParam,
          country: countryParam,
          customerType: typeParam,
          contactScope,
          roleTags: roleParam,
        })
      ).data,
  });

  useEffect(() => {
    setExcludedEmails(new Set());
  }, [preview?.recipients]);

  const allRecipients = preview?.recipients || [];

  const checkedRecipients = useMemo(
    () => allRecipients.filter((r: any) => !excludedEmails.has(r.email)),
    [allRecipients, excludedEmails],
  );

  const visibleRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return allRecipients;
    return allRecipients.filter((r: any) => {
      const hay = `${r.full_name || ''} ${r.company_name || ''} ${r.email || ''} ${r.country || ''} ${r.role_tag || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allRecipients, recipientSearch]);

  const bccString = useMemo(
    () => checkedRecipients.map((r: any) => r.email).join(bccDelimiter === ';' ? '; ' : ', '),
    [checkedRecipients, bccDelimiter],
  );

  const toggleEmail = (email: string) => {
    setExcludedEmails((prev) => {
      const next = new Set(prev);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      return next;
    });
  };

  const handleSelectVisible = () => {
    setExcludedEmails((prev) => {
      const next = new Set(prev);
      for (const r of visibleRecipients) next.delete(r.email);
      return next;
    });
  };

  const handleUnselectVisible = () => {
    setExcludedEmails((prev) => {
      const next = new Set(prev);
      for (const r of visibleRecipients) next.add(r.email);
      return next;
    });
  };

  const handleCopyBcc = async () => {
    if (!bccString) return;
    try {
      await navigator.clipboard.writeText(bccString);
    } catch {
      const el = document.createElement('textarea');
      el.value = bccString;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setCopiedBcc(true);
    setTimeout(() => setCopiedBcc(false), 2000);
  };

  const handleExport = async () => {
    const res = await api.post(
      '/campaigns/export-excel',
      {
        division,
        region: regionParam,
        country: countryParam,
        customerType: typeParam,
        contactScope,
        roleTags: roleParam,
      },
      { responseType: 'blob' },
    );
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Earthfoam_CRM_Email_List.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSendCampaign = async () => {
    if (!subject.trim() || !(preview?.eligibleCount > 0)) return;
    setSending(true);
    setSendMsg('');
    try {
      const res = await api.post('/campaigns/send', {
        division,
        region: regionParam,
        country: countryParam,
        customerType: typeParam,
        contactScope,
        roleTags: roleParam,
        template_id: templateId,
        name: subject.trim(),
        subject: subject.trim(),
        body_html: bodyHtml,
      });
      setSendMsg(
        `Logged manual BCC campaign #${res.data.id} for ${res.data.sent_count} recipient(s) in CRM history. Remember to send the email from your own mailbox using the BCC list.`,
      );
      setConfirmLogOpen(false);
      qc.invalidateQueries({ queryKey: ['campaign-history'] });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">Email Lists &amp; Group Campaigns</h1>
          <p className="text-[11px] text-muted">
            Filter by region, country, or customer type — export, save templates, or send group emails
          </p>
        </div>
        {canEditCampaigns ? (
          <Button variant="outlined" size="sm" onClick={handleExport}>
            <Download className="w-3.5 h-3.5" />
            Export Filtered Excel
          </Button>
        ) : null}
      </div>

      {/* 3-Tab Workspace Switcher */}
      <div className="flex items-center justify-between gap-2 flex-wrap border-b border-border-subtle pb-2">
        <div className="inline-flex rounded-xl border border-border bg-white p-1 gap-1 flex-wrap">
          {[
            { id: 'audience', label: `1. Audience & BCC (${checkedRecipients.length})` },
            { id: 'compose', label: '2. Compose & AI Tools' },
            { id: 'history', label: `3. Sent History (${history.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as CampaignTab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeTab === t.id
                  ? 'bg-brand-solid text-white shadow-sm'
                  : 'text-muted hover:text-ink hover:bg-surface-muted'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outlined"
            size="sm"
            disabled={!bccString}
            onClick={handleCopyBcc}
            title="Copy selected recipients for Gmail/Outlook BCC"
          >
            {copiedBcc ? <Check className="w-3.5 h-3.5 text-[#067647]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedBcc ? 'Copied BCC!' : `Copy BCC (${checkedRecipients.length} · ${bccDelimiter})`}
          </Button>
          {activeTab === 'audience' ? (
            <Button variant="primary" size="sm" onClick={() => setActiveTab('compose')}>
              Next: Compose Email
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      {/* TAB 1: Audience & BCC List */}
      {activeTab === 'audience' ? (
        <div className="space-y-3">
          {/* Audience Filter Bar */}
          <Card title="Audience Filters" subtitle="Filter companies & contacts before copying BCC or sending">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-bold text-ink block mb-1">Region (multi-select)</label>
            <MultiSearchSelect
              values={selectedRegions}
              onChange={(nextRegions) => {
                setSelectedRegions(nextRegions);
                if (nextRegions.length > 0 && selectedCountries.length > 0) {
                  const allowed = new Set(
                    countries
                      .filter((c: any) => nextRegions.includes(c.region))
                      .map((c: any) => c.country),
                  );
                  const pruned = selectedCountries.filter((cname) => allowed.has(cname));
                  if (pruned.length !== selectedCountries.length) {
                    setSelectedCountries(pruned);
                  }
                }
              }}
              options={regions.map((r) => ({ value: r, label: r }))}
              placeholder="All Regions"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Country (multi-select)</label>
            <MultiSearchSelect
              values={selectedCountries}
              onChange={setSelectedCountries}
              options={filteredCountryOptions}
              placeholder="All Countries"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Customer Type (multi-select)</label>
            <MultiSearchSelect
              values={selectedTypes}
              onChange={setSelectedTypes}
              options={[
                { value: 'POTENTIAL', label: 'Potential' },
                { value: 'SAMPLE', label: 'Sample' },
                { value: 'CURRENT', label: 'Current' },
                { value: 'INACTIVE', label: 'Inactive' },
                { value: 'CLOSED', label: 'Closed' },
              ]}
              placeholder="All Types"
            />
          </div>
        </div>

        <div className="mt-3 pt-2.5 border-t border-border-subtle flex items-center gap-2 flex-wrap text-xs">
          <span className="font-bold text-ink">Contacts Per Company:</span>
          {[
            { id: 'ALL', label: 'All Active Contacts' },
            { id: 'PRIMARY_ONLY', label: 'Primary Contact Only (1 per company)' },
            { id: 'ROLES', label: 'Filter by Role' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setContactScope(opt.id as 'ALL' | 'PRIMARY_ONLY' | 'ROLES')}
              className={`px-3 py-1 rounded-full font-semibold transition-colors ${
                contactScope === opt.id
                  ? 'bg-brand-solid text-white'
                  : 'bg-white border border-border text-muted hover:text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {contactScope === 'ROLES' ? (
            <div className="w-64">
              <MultiSearchSelect
                values={selectedRoles}
                onChange={setSelectedRoles}
                options={[
                  { value: 'PRIMARY', label: 'Primary' },
                  { value: 'PURCHASING', label: 'Purchasing' },
                  { value: 'MARKETING', label: 'Marketing' },
                  { value: 'FINANCE', label: 'Finance' },
                  { value: 'LOGISTICS', label: 'Logistics' },
                  { value: 'OTHER', label: 'Other' },
                ]}
                placeholder="Select contact roles..."
              />
            </div>
          ) : null}
        </div>

        <div className="mt-2.5 flex items-center gap-2 flex-wrap">
          <StatusChip
            label={
              isLoading
                ? 'Calculating...'
                : `${preview?.eligibleCount || 0} eligible recipient(s)`
            }
            tone="success"
          />
          <StatusChip
            label={`${preview?.excludedCount || 0} excluded (opt-out / bounced)`}
            tone="neutral"
          />
        </div>
      </Card>

      {/* Matched Recipients & BCC Copy */}
      <Card title="Matched Recipients & BCC Copy" subtitle="Deduplicated by email address · Uncheck to exclude from BCC list">
        <div className="space-y-2.5 text-xs">
            {/* Copy for Mailbox BCC */}
            <div className="p-2.5 rounded-lg bg-surface-subtle border border-border-subtle space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-bold text-ink">
                  BCC Email List ({checkedRecipients.length})
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="inline-flex rounded-full border border-border bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setBccDelimiter(',')}
                      className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
                        bccDelimiter === ','
                          ? 'bg-brand-soft text-brand-text'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      , Comma (Gmail / IceWarp)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBccDelimiter(';')}
                      className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
                        bccDelimiter === ';'
                          ? 'bg-brand-soft text-brand-text'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      ; Semicolon (Outlook)
                    </button>
                  </div>
                  <Button
                    variant="tonal"
                    size="sm"
                    disabled={!bccString}
                    onClick={handleCopyBcc}
                  >
                    {copiedBcc ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedBcc ? 'Copied!' : 'Copy BCC'}
                  </Button>
                </div>
              </div>
              <textarea
                rows={3}
                readOnly
                value={bccString}
                onFocus={(e) => e.currentTarget.select()}
                placeholder="No recipients selected..."
                className="w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-[11px] font-mono text-ink focus:outline-none focus:border-brand resize-y"
              />
            </div>

            {/* Search & Select/Unselect Controls */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={recipientSearch}
                  onChange={(e) => setRecipientSearch(e.target.value)}
                  placeholder="Search customer, company, email..."
                  className="w-full h-7 rounded-full border border-border pl-8 pr-7 text-xs bg-surface-subtle focus:outline-none focus:border-brand"
                />
                {recipientSearch ? (
                  <button
                    type="button"
                    onClick={() => setRecipientSearch('')}
                    aria-label="Clear recipient search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] text-muted">
                  {checkedRecipients.length} of {allRecipients.length} selected
                  {recipientSearch.trim() ? ` · Showing ${visibleRecipients.length}` : ''}
                </span>
                <button
                  type="button"
                  onClick={handleSelectVisible}
                  className="text-[11px] font-semibold text-brand-text hover:underline"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleUnselectVisible}
                  className="text-[11px] font-semibold text-muted hover:text-ink hover:underline"
                >
                  Unselect All
                </button>
              </div>
            </div>

            {/* Recipient Checkbox List */}
            <div className="max-h-80 overflow-y-auto divide-y divide-border-subtle">
              {visibleRecipients.length === 0 ? (
                <div className="py-6 text-center text-muted">
                  No matching recipients found.
                </div>
              ) : (
                visibleRecipients.map((r: any) => {
                  const isChecked = !excludedEmails.has(r.email);
                  return (
                    <label
                      key={r.email}
                      className={`py-2 flex items-center justify-between gap-2 cursor-pointer transition-opacity ${
                        isChecked ? '' : 'opacity-55'
                      }`}
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleEmail(r.email)}
                          className="mt-0.5 rounded border-border accent-[#EA805C] cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-ink truncate">
                            {r.full_name} ·{' '}
                            <span className="font-normal text-muted">{r.company_name}</span>
                          </div>
                          <div className="text-muted flex items-center gap-1 truncate">
                            <Mail className="w-3 h-3 shrink-0" />
                            <span className="truncate">{r.email}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {r.role_tag ? <StatusChip label={r.role_tag} tone="neutral" /> : null}
                        <StatusChip label={r.customer_type} tone="brand" />
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </Card>
        </div>
      ) : null}

      {/* TAB 2: Compose & AI Tools */}
      {activeTab === 'compose' ? (
        <Card
          title="Compose Email"
          subtitle={`Targeting ${checkedRecipients.length} selected recipient(s)${
            selectedCountries.length > 0 ? ` · ${selectedCountries.join(', ')}` : ''
          }`}
          headerAction={
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                variant={textChatDrawerOpen ? 'tonal' : 'outlined'}
                size="sm"
                onClick={() => setTextChatDrawerOpen(true)}
              >
                <Sparkles className="w-3.5 h-3.5" />
                AI Greeting Chat
              </Button>
              <Button
                variant="outlined"
                size="sm"
                onClick={() => setCardDrawerOpen(true)}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                AI Greeting Card
              </Button>
              {canEditCampaigns ? (
                <Button
                  variant="outlined"
                  size="sm"
                  onClick={() => {
                    setTplName(subject || '');
                    setSaveTplOpen(true);
                  }}
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Save Template
                </Button>
              ) : null}
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            {/* Compact Audience Summary Strip */}
            <div className="px-2.5 py-2 rounded-lg bg-surface-subtle border border-border-subtle flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[11px] text-body">
                <Users className="w-3.5 h-3.5 text-brand-text shrink-0" />
                <span>
                  <strong className="text-ink">{checkedRecipients.length}</strong> recipient(s)
                  selected
                  {selectedRegions.length > 0 ? ` · Regions: ${selectedRegions.join(', ')}` : ''}
                  {selectedCountries.length > 0 ? ` · Countries: ${selectedCountries.join(', ')}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('audience')}
                className="text-[11px] font-bold text-brand-text hover:underline"
              >
                Edit Audience
              </button>
            </div>

            {templates.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-muted">Templates:</span>
                {templates.map((tpl: any) => (
                  <span
                    key={tpl.id}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-muted border border-border-subtle"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateId(tpl.id);
                        setSubject(tpl.subject);
                        setBodyHtml(tpl.body_html);
                      }}
                      className="font-semibold text-ink hover:text-brand-text"
                    >
                      {tpl.name}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.delete(`/campaigns/templates/${tpl.id}`);
                        qc.invalidateQueries({ queryKey: ['campaign-templates'] });
                      }}
                      className="text-muted hover:text-[#B42318]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            {sendMsg ? (
              <div className="p-2 rounded-lg bg-[#DCFCE7] text-[#166534] font-semibold">
                {sendMsg}
              </div>
            ) : null}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-bold text-ink">Subject</label>
                <button
                  type="button"
                  disabled={!subject.trim()}
                  onClick={handleCopySubject}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text hover:underline disabled:opacity-40"
                >
                  {copiedSubject ? (
                    <>
                      <Check className="w-3 h-3 text-[#067647]" />
                      Copied Subject
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy Subject
                    </>
                  )}
                </button>
              </div>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Happy Chinese New Year from Earthfoam!"
                className="w-full h-8 rounded-lg border border-border px-3"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-bold text-ink">Email Body</label>
                <button
                  type="button"
                  onClick={handleCopyBodyText}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text hover:underline"
                >
                  {copiedBody ? (
                    <>
                      <Check className="w-3 h-3 text-[#067647]" />
                      Copied Text
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy Message Text
                    </>
                  )}
                </button>
              </div>
              <RichTextEditor
                value={bodyHtml}
                onChange={setBodyHtml}
                minHeight={200}
                mergeTags={[
                  { label: 'First Name', token: '{{first_name}}' },
                  { label: 'Company Name', token: '{{company_name}}' },
                ]}
              />
            </div>

            <div>
              <label className="font-bold text-ink block mb-1">Attachments (PDF, Catalogs, Price Lists, Greeting Cards)</label>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-white text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer">
                  <Paperclip className="w-3.5 h-3.5" />
                  Attach Files
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) setAttachments((prev) => [...prev, ...files]);
                      e.target.value = '';
                    }}
                  />
                </label>
                {attachments.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-muted border border-border-subtle text-[11px] font-semibold text-ink"
                  >
                    <Paperclip className="w-3 h-3 text-muted" />
                    {f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-muted hover:text-[#B42318]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-surface-subtle border border-border-subtle">
              <div className="flex items-center justify-between mb-1">
                <div className="font-bold text-muted">Auto-appended Signature:</div>
                <button
                  type="button"
                  onClick={() => {
                    setSigHtml(user?.signature_html || `<strong>${user?.full_name || ''}</strong>`);
                    setSigOpen(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text hover:underline"
                >
                  <Edit3 className="w-3 h-3" />
                  Edit Signature
                </button>
              </div>
              <div
                className="text-xs text-ink"
                dangerouslySetInnerHTML={{
                  __html: sanitizeHtml(
                    sigHtml || user?.signature_html || `<strong>${user?.full_name || ''}</strong>`,
                  ),
                }}
              />
            </div>

            {canFullCampaigns ? (
              <div className="space-y-2.5">
                {checkedRecipients.length > 50 ? (
                  <div className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle space-y-1.5">
                    <div className="text-xs font-bold text-ink">
                      Batched BCC Copy ({checkedRecipients.length} recipients)
                    </div>
                    <BccBatchPanel
                      emails={checkedRecipients.map((r: any) => r.email)}
                      batchSize={50}
                      onCopied={() => setCopiedBcc(true)}
                    />
                  </div>
                ) : null}

                <div className="flex items-center gap-2 flex-wrap">
                  <StatusChip label={`Subject ${copiedSubject ? '✓' : '○'}`} tone={copiedSubject ? 'success' : 'neutral'} />
                  <StatusChip label={`Body ${copiedBody ? '✓' : '○'}`} tone={copiedBody ? 'success' : 'neutral'} />
                  <StatusChip label={`BCC ${copiedBcc ? '✓' : '○'}`} tone={copiedBcc ? 'success' : 'neutral'} />
                  <StatusChip label={`Files ${attachments.length > 0 ? '✓' : '○'}`} tone={attachments.length > 0 ? 'success' : 'neutral'} />
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    variant="primary"
                    loading={sending}
                    disabled={!subject.trim() || !(preview?.eligibleCount > 0)}
                    onClick={() => setConfirmLogOpen(true)}
                  >
                    <Send className="w-3.5 h-3.5" />
                    Log Manual BCC Send ({preview?.eligibleCount || 0})
                  </Button>
                  <span className="text-[11px] text-muted">
                    Records this campaign in CRM history after you send via your own mailbox BCC.
                  </span>
                </div>
              </div>
            ) : (
              <StatusChip label="Bulk campaign logging requires Full Access" tone="neutral" />
            )}
          </div>
        </Card>
      ) : null}

      {/* TAB 3: Sent Campaigns History */}
      {activeTab === 'history' ? (
        <Card title="Sent Campaigns History">
          <div className="divide-y divide-border-subtle text-xs">
            {history.length === 0 ? (
              <div className="py-6 text-center text-muted">No campaigns sent yet.</div>
            ) : (
              history.map((c: any) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="font-bold text-ink">{c.subject}</div>
                    <div className="text-muted">
                      By {c.created_by_name} · Filters:{' '}
                      {[c.filter_region, c.filter_country, c.filter_customer_type]
                        .filter(Boolean)
                        .join(' · ') || 'All'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusChip label={`${c.sent_count} sent`} tone="success" />
                    <StatusChip label={c.status} tone="neutral" />
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      ) : null}

      {/* AI Greeting Text Chat Slide-Over Drawer */}
      <SlideOverDrawer
        open={textChatDrawerOpen}
        onClose={() => setTextChatDrawerOpen(false)}
        title="AI Holiday Greeting Assistant"
        subtitle="Chat to draft & refine your greeting, then send it to the email body"
      >
        <GreetingTextChat
          initialEvent={greetingEvent || subject}
          country={selectedCountries.join(', ')}
          customerType={selectedTypes.join(', ')}
          autoStart={searchParams.get('autoGenerate') === '1'}
          onApplyToEmail={(newSubj, newBodyHtml) => {
            if (newSubj) setSubject(newSubj);
            if (newBodyHtml) setBodyHtml(newBodyHtml);
            setSendMsg('Greeting applied to Subject and Email Body.');
            setTextChatDrawerOpen(false);
          }}
        />
      </SlideOverDrawer>

      {/* AI Greeting Card Studio Slide-Over Drawer */}
      <SlideOverDrawer
        open={cardDrawerOpen}
        onClose={() => setCardDrawerOpen(false)}
        title="AI Holiday Greeting Card Studio"
        subtitle={
          greetingEvent || subject
            ? `Occasion: ${greetingEvent || subject}`
            : 'Create a branded holiday card to copy, download, or attach'
        }
      >
        <GreetingCardStudio
          embedded
          eventTitle={greetingEvent || subject}
          country={selectedCountries.join(', ')}
          onAttachFile={(file) => {
            setAttachments((prev) => [...prev, file]);
            setSendMsg(`Attached greeting card "${file.name}" to email.`);
            setCardDrawerOpen(false);
          }}
        />
      </SlideOverDrawer>

      {/* Save Template Modal */}
      <Modal
        open={saveTplOpen}
        onClose={() => setSaveTplOpen(false)}
        title="Save Email Template"
        maxWidth="sm"
        footer={
          <>
            <Button variant="outlined" onClick={() => setSaveTplOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!tplName.trim() || !subject.trim()}
              onClick={async () => {
                await api.post('/campaigns/templates', {
                  name: tplName.trim(),
                  category: tplCategory,
                  subject,
                  body_html: bodyHtml,
                });
                setSaveTplOpen(false);
                qc.invalidateQueries({ queryKey: ['campaign-templates'] });
              }}
            >
              Save Template
            </Button>
          </>
        }
      >
        <div className="space-y-2.5 text-xs">
          <div>
            <label className="font-bold text-ink block mb-1">Template Name *</label>
            <input
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="e.g. Chinese New Year Greeting"
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Category</label>
            <input
              value={tplCategory}
              onChange={(e) => setTplCategory(e.target.value)}
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
        </div>
      </Modal>
      {/* Edit Signature Inline Modal */}
      <Modal
        open={sigOpen}
        onClose={() => setSigOpen(false)}
        title="Edit My Email Signature"
        maxWidth="md"
        footer={
          <>
            <Button variant="outlined" onClick={() => setSigOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={sigSaving}
              onClick={async () => {
                setSigSaving(true);
                try {
                  await api.put('/auth/me/signature', { signature_html: sigHtml });
                  setSigOpen(false);
                } finally {
                  setSigSaving(false);
                }
              }}
            >
              Save Signature
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <RichTextEditor value={sigHtml} onChange={setSigHtml} minHeight={140} />
          <div className="p-2.5 rounded-lg bg-surface-subtle border border-border-subtle">
            <div className="font-bold text-muted mb-1">Preview:</div>
            <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(sigHtml) || '<em>No signature</em>' }} />
          </div>
        </div>
      </Modal>

      <Modal
        open={confirmLogOpen}
        onClose={() => setConfirmLogOpen(false)}
        title="Log Manual BCC Campaign"
        subtitle={`Subject: ${subject || '(No subject)'}`}
        footer={
          <>
            <Button
              variant="outlined"
              disabled={sending}
              onClick={() => setConfirmLogOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" loading={sending} onClick={handleSendCampaign}>
              Confirm &amp; Log in CRM
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs text-body">
          <p className="font-semibold text-ink">
            Earthfoam CRM does not automatically send bulk emails.
          </p>
          <p>
            Copy the BCC email list from <strong>Tab 1 (Audience &amp; BCC)</strong> and send the
            message from your Gmail or IceWarp mailbox, then confirm here to record this campaign
            on <strong>{preview?.eligibleCount || 0}</strong> recipient timeline(s).
          </p>
        </div>
      </Modal>
    </div>
  );
};
