import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Inbox,
  Mail,
  Paperclip,
  Pin,
  Search,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, SearchSelect, StatusChip } from '@/components/ui';
import { formatDate, formatDateTime } from '@/lib/date';

interface EmailThread {
  key: string;
  companyId: number;
  companyName: string;
  companyCountry: string;
  subject: string;
  messages: any[];
  latest: any;
  reps: string[];
  hasPinned: boolean;
  hasAttachments: boolean;
}

export const EmailsPage: React.FC = () => {
  const { division } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [companyId, setCompanyId] = useState<string>(() => searchParams.get('companyId') || '');
  const [repId, setRepId] = useState<string>('');
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [onlyAttachments, setOnlyAttachments] = useState(false);
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  useEffect(() => {
    const cid = searchParams.get('companyId');
    const q = searchParams.get('q');
    if (cid !== null) setCompanyId(cid);
    if (q !== null) setSearch(q);
  }, [searchParams]);

  const { data: companies = [] } = useQuery({
    queryKey: ['companies-mini', division],
    queryFn: async () =>
      (await api.get(`/companies${division ? `?division=${division}` : ''}`)).data,
  });

  const { data: users = [] } = useQuery({
    queryKey: ['crm-users'],
    queryFn: async () => (await api.get('/users')).data,
  });

  const { data: emails = [], isLoading } = useQuery({
    queryKey: ['customer-emails', division, companyId, repId, search, onlyPinned, onlyAttachments],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (division) p.set('division', String(division));
      if (companyId) p.set('companyId', companyId);
      if (repId) p.set('repId', repId);
      if (search.trim()) p.set('search', search.trim());
      if (onlyPinned) p.set('onlyPinned', 'true');
      if (onlyAttachments) p.set('onlyAttachments', 'true');
      return (await api.get(`/companies/emails?${p.toString()}`)).data;
    },
  });

  const threads = useMemo<EmailThread[]>(() => {
    const map = new Map<string, any[]>();
    for (const em of emails) {
      const key = `${em.company_id}:${em.thread_key || em.id}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(em);
    }

    const list: EmailThread[] = [];
    map.forEach((msgs, key) => {
      const sorted = [...msgs].sort(
        (a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime(),
      );
      const latest = sorted[sorted.length - 1];
      const reps = Array.from(new Set(sorted.map((m) => m.rep_name).filter(Boolean))) as string[];
      list.push({
        key,
        companyId: Number(latest.company_id),
        companyName: latest.company_name || 'Unknown Company',
        companyCountry: latest.company_country || '',
        subject: latest.subject || '(no subject)',
        messages: sorted,
        latest,
        reps,
        hasPinned: sorted.some((m) => Boolean(m.is_pinned)),
        hasAttachments: sorted.some((m) => Boolean(m.has_attachments)),
      });
    });

    return list.sort(
      (a, b) => new Date(b.latest.sent_at).getTime() - new Date(a.latest.sent_at).getTime(),
    );
  }, [emails]);

  useEffect(() => {
    if (threads.length === 0) {
      setSelectedThreadKey(null);
      return;
    }
    if (!selectedThreadKey || !threads.some((t) => t.key === selectedThreadKey)) {
      setSelectedThreadKey(threads[0].key);
    }
  }, [threads, selectedThreadKey]);

  const activeThread = useMemo(
    () => threads.find((t) => t.key === selectedThreadKey) || null,
    [threads, selectedThreadKey],
  );

  const companyOptions = useMemo(
    () =>
      companies.map((c: any) => ({
        value: String(c.id),
        label: c.name,
        sublabel: c.country || '',
      })),
    [companies],
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">Customer Emails</h1>
          <p className="text-[11px] text-muted">
            Full-screen reader for synced multi-rep customer conversations
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <StatusChip label={`${threads.length} thread(s)`} tone="brand" />
          <StatusChip label={`${emails.length} message(s)`} tone="neutral" />
        </div>
      </div>

      {/* Filter Bar */}
      <Card>
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <SearchSelect
            size="sm"
            value={companyId}
            onChange={(val) => {
              setCompanyId(val);
              setSearchParams(val ? { companyId: val } : {});
            }}
            options={companyOptions}
            placeholder="All Companies"
            className="w-56"
          />
          <select
            value={repId}
            onChange={(e) => setRepId(e.target.value)}
            className="h-7 rounded-full border border-border bg-white px-2.5 text-xs text-body"
          >
            <option value="">All Reps</option>
            {users.map((u: any) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1.5 h-7 rounded-full border border-border bg-surface-subtle px-2.5 w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-muted shrink-0" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search subject, body, company..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyPinned((v) => !v)}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full font-semibold border ${
              onlyPinned
                ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#92400E]'
                : 'bg-white border-border text-muted hover:text-ink'
            }`}
          >
            <Pin className="w-3 h-3" />
            Pinned Only
          </button>
          <button
            type="button"
            onClick={() => setOnlyAttachments((v) => !v)}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full font-semibold border ${
              onlyAttachments
                ? 'bg-brand-bg border-brand text-brand-text'
                : 'bg-white border-border text-muted hover:text-ink'
            }`}
          >
            <Paperclip className="w-3 h-3" />
            Attachments
          </button>
        </div>
      </Card>

      {/* Split-Pane Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left Pane: Thread List */}
        <div
          className={`lg:col-span-4 bg-white border border-border-subtle rounded-xl overflow-hidden flex-col max-h-[calc(100vh-210px)] ${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-3 py-2 border-b border-border-subtle bg-surface-muted text-[11px] font-bold uppercase tracking-wider text-muted">
            Conversations ({threads.length})
          </div>
          <div className="overflow-y-auto divide-y divide-border-subtle flex-1">
            {isLoading ? (
              <div className="p-6 text-center text-xs text-muted">Loading emails...</div>
            ) : threads.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted space-y-1.5">
                <Inbox className="w-6 h-6 mx-auto text-muted/60" />
                <div>No synced customer emails match these filters.</div>
              </div>
            ) : (
              threads.map((thr) => {
                const active = thr.key === activeThread?.key;
                return (
                  <button
                    key={thr.key}
                    type="button"
                    onClick={() => {
                      setSelectedThreadKey(thr.key);
                      setMobileShowThread(true);
                    }}
                    className={`w-full text-left p-3 transition-colors space-y-1 ${
                      active
                        ? 'bg-brand-bg/50 border-l-2 border-brand-solid'
                        : 'hover:bg-surface-subtle'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-brand-text truncate">
                        {thr.companyName}
                      </span>
                      <span className="text-[10px] text-muted shrink-0">
                        {formatDate(thr.latest.sent_at)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-extrabold text-ink truncate">{thr.subject}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {thr.hasPinned ? <Pin className="w-3 h-3 text-[#D97706]" /> : null}
                        {thr.hasAttachments ? <Paperclip className="w-3 h-3 text-muted" /> : null}
                        <span className="px-1.5 py-0.5 rounded-full bg-surface-muted text-[10px] font-bold text-body">
                          {thr.messages.length}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-muted line-clamp-1">
                      {thr.latest.snippet || thr.latest.body_text || ''}
                    </div>
                    {thr.reps.length > 0 ? (
                      <div className="text-[10px] text-muted truncate">
                        Reps: {thr.reps.join(', ')}
                      </div>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Full Conversation */}
        <div
          className={`lg:col-span-8 bg-white border border-border-subtle rounded-xl overflow-hidden flex-col max-h-[calc(100vh-210px)] ${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeThread ? (
            <div className="p-12 text-center text-xs text-muted space-y-2 m-auto">
              <Mail className="w-8 h-8 mx-auto text-muted/50" />
              <div className="font-semibold text-ink">Select a conversation to read</div>
              <p>Pick any customer thread on the left to view the full email history.</p>
            </div>
          ) : (
            <>
              <div className="px-3 sm:px-4 py-3 border-b border-border-subtle bg-surface-subtle flex items-center justify-between gap-2 flex-wrap">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden inline-flex items-center gap-1 text-[11px] font-bold text-brand-text mb-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Conversations
                  </button>
                  <h2 className="text-sm font-extrabold text-ink truncate">{activeThread.subject}</h2>
                  <div className="text-[11px] text-muted">
                    {activeThread.companyName}
                    {activeThread.companyCountry ? ` · ${activeThread.companyCountry}` : ''} ·{' '}
                    {activeThread.messages.length} message(s)
                  </div>
                </div>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() => navigate(`/companies?open=${activeThread.companyId}`)}
                >
                  Open Company
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>

              <div className="p-4 space-y-3 overflow-y-auto flex-1">
                {activeThread.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-xl border ${
                      m.is_pinned
                        ? 'border-[#F59E0B] bg-[#FFFBEB]/50'
                        : 'border-border-subtle bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap pb-2 border-b border-border-subtle">
                      <div className="space-y-0.5 text-xs min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusChip
                            label={m.direction === 'INBOUND' ? 'Inbound' : 'Outbound'}
                            tone={m.direction === 'INBOUND' ? 'info' : 'brand'}
                          />
                          <span className="font-bold text-ink">{m.from_email}</span>
                          {m.rep_name ? (
                            <span className="text-[11px] text-muted">· Rep: {m.rep_name}</span>
                          ) : null}
                        </div>
                        {m.to_emails ? (
                          <div className="text-[11px] text-muted">To: {m.to_emails}</div>
                        ) : null}
                        {m.cc_emails ? (
                          <div className="text-[11px] text-muted">CC: {m.cc_emails}</div>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-muted">
                          {formatDateTime(m.sent_at)}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.patch(`/companies/emails/${m.id}/pin`);
                            qc.invalidateQueries({ queryKey: ['customer-emails'] });
                            qc.invalidateQueries({
                              queryKey: ['company-detail', activeThread.companyId],
                            });
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                            m.is_pinned
                              ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#92400E]'
                              : 'bg-surface-subtle border-border text-muted hover:text-ink'
                          }`}
                          title={m.is_pinned ? 'Unpin email' : 'Pin key email'}
                        >
                          <Pin className="w-3 h-3" />
                          {m.is_pinned ? 'Pinned' : 'Pin'}
                        </button>
                      </div>
                    </div>

                    <pre className="whitespace-pre-wrap font-sans text-xs text-body leading-relaxed mt-2.5">
                      {m.body_text || m.snippet || '(no body)'}
                    </pre>

                    {m.attachments?.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-2.5 mt-2.5 border-t border-border-subtle">
                        {m.attachments.map((att: any) => (
                          <button
                            key={att.id}
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await api.get(
                                  `/companies/emails/attachments/${att.id}/url`,
                                );
                                if (res.data?.url) window.open(res.data.url, '_blank');
                              } catch (err: any) {
                                window.alert(
                                  err?.response?.data?.message ||
                                    'Attachment file is not stored in S3.',
                                );
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                              att.s3_key
                                ? 'bg-brand-bg/60 border-brand/40 text-brand-text hover:bg-brand-bg cursor-pointer'
                                : 'bg-surface-muted border-border-subtle text-muted cursor-default'
                            }`}
                            title={att.s3_key ? 'Open attachment' : 'Metadata only'}
                          >
                            <Paperclip className="w-3 h-3" />
                            {att.filename}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
