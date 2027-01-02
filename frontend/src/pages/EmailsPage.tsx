import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Clock,
  Eye,
  EyeOff,
  Inbox,
  Mail,
  Paperclip,
  Pin,
  Search,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, SearchSelect, Skeleton, StatusChip } from '@/components/ui';
import { EmailMessageCard } from '@/components/EmailMessageCard';
import { EmailAiSummary } from '@/components/EmailAiSummary';
import {
  detectThreadTopics,
  formatSmartEmailTime,
  getInitials,
  normalizeThreadSubject,
  splitQuotedReply,
  type ThreadTopicTag,
} from '@/lib/emailFormat';

interface EmailThread {
  key: string;
  rawThreadKey: string;
  companyId: number;
  companyName: string;
  companyCountry: string;
  subject: string;
  messages: any[];
  latest: any;
  reps: string[];
  contacts: string[];
  topics: ThreadTopicTag[];
  needsReply: boolean;
  hasPinned: boolean;
  hasPrivate: boolean;
  allPrivate: boolean;
  hasAttachments: boolean;
}

const TOPIC_OPTIONS = [
  'ALL',
  'Pricing',
  'Samples',
  'PO / Order',
  'Shipment',
  'QC / Spec',
  'Certificates',
] as const;

export const EmailsPage: React.FC = () => {
  const { division, user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [companyId, setCompanyId] = useState<string>(() => searchParams.get('companyId') || '');
  const [repId, setRepId] = useState<string>(() => searchParams.get('repId') || '');
  const [ownerRepId, setOwnerRepId] = useState<string>(() => searchParams.get('ownerRepId') || '');
  const [minAgeHours, setMinAgeHours] = useState<string>(() => searchParams.get('minAgeHours') || '');
  const [windowDays, setWindowDays] = useState<string>(() => searchParams.get('windowDays') || '');
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(() => searchParams.get('q') || '');
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [onlyAttachments, setOnlyAttachments] = useState(false);
  const [onlyUnanswered, setOnlyUnanswered] = useState(() => searchParams.get('unanswered') === '1');
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [selectedThreadKeys, setSelectedThreadKeys] = useState<Record<string, boolean>>({});
  const [topicFilter, setTopicFilter] = useState<string>('ALL');
  const [contactFilter, setContactFilter] = useState<string>('');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [expandedMessages, setExpandedMessages] = useState<Record<number, boolean>>({});
  const listSentinelRef = useRef<HTMLDivElement | null>(null);
  const threadRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const cid = searchParams.get('companyId');
    const q = searchParams.get('q');
    const rid = searchParams.get('repId');
    const orid = searchParams.get('ownerRepId');
    const age = searchParams.get('minAgeHours');
    const win = searchParams.get('windowDays');
    const unans = searchParams.get('unanswered');
    if (cid !== null) setCompanyId(cid);
    if (q !== null) setSearch(q);
    if (rid !== null) setRepId(rid);
    if (orid !== null) setOwnerRepId(orid);
    if (age !== null) setMinAgeHours(age);
    if (win !== null) setWindowDays(win);
    if (unans !== null) setOnlyUnanswered(unans === '1');
  }, [searchParams]);

  const { data: companies = [] } = useQuery({
    queryKey: ['companies-mini', division],
    queryFn: async () =>
      (await api.get(`/companies/options${division ? `?division=${division}` : ''}`)).data,
  });

  const { data: users = [] } = useQuery({
    queryKey: ['crm-users'],
    queryFn: async () => (await api.get('/users')).data,
  });

  const {
    data: emailPages,
    isLoading,
    isFetchingNextPage: fetchingMore,
    hasNextPage: hasMoreEmails,
    fetchNextPage: fetchMoreEmails,
  } = useInfiniteQuery({
    queryKey: [
      'customer-emails',
      division,
      companyId,
      repId,
      ownerRepId,
      minAgeHours,
      windowDays,
      debouncedSearch,
      onlyPinned,
      onlyAttachments,
      onlyUnanswered,
    ],
    initialPageParam: 0,
    queryFn: async ({ pageParam = 0 }) => {
      const p = new URLSearchParams({
        paginated: 'true',
        limit: '50',
        offset: String(pageParam),
      });
      if (division) p.set('division', String(division));
      if (companyId) p.set('companyId', companyId);
      if (ownerRepId) p.set('ownerRepId', ownerRepId);
      else if (repId) p.set('repId', repId);
      if (debouncedSearch) p.set('search', debouncedSearch);
      if (onlyPinned) p.set('onlyPinned', 'true');
      if (onlyAttachments) p.set('onlyAttachments', 'true');
      if (onlyUnanswered) {
        p.set('onlyUnanswered', 'true');
        if (minAgeHours) p.set('minAgeHours', minAgeHours);
        if (windowDays) p.set('windowDays', windowDays);
      }
      return (await api.get(`/companies/emails?${p.toString()}`)).data;
    },
    getNextPageParam: (lastPage: any) => (lastPage?.hasMore ? lastPage.nextOffset : undefined),
  });

  const emails = useMemo(
    () => (emailPages?.pages || []).flatMap((p: any) => p?.items || []),
    [emailPages],
  );
  const totalEmails = Number(emailPages?.pages?.[0]?.total ?? emails.length);

  useEffect(() => {
    if (!hasMoreEmails || fetchingMore) return;
    const el = listSentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchMoreEmails();
        }
      },
      { rootMargin: '120px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMoreEmails, fetchingMore, fetchMoreEmails]);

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
        (a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime(),
      );
      const latest = sorted[0];
      const reps = Array.from(new Set(sorted.map((m) => m.rep_name).filter(Boolean))) as string[];
      const contacts = Array.from(
        new Set(
          sorted
            .filter((m) => m.direction === 'INBOUND')
            .map((m) => String(m.contact_name || m.from_email || '').trim())
            .filter(Boolean),
        ),
      );
      const subject = normalizeThreadSubject(latest.subject);
      const latestBody =
        splitQuotedReply(latest.body_text || latest.snippet || '').mainText || latest.snippet || '';
      const topics = detectThreadTopics(subject, latestBody);

      list.push({
        key,
        rawThreadKey: String(latest.thread_key || ''),
        companyId: Number(latest.company_id),
        companyName: latest.company_name || 'Unknown Company',
        companyCountry: latest.company_country || '',
        subject,
        messages: sorted,
        latest,
        reps,
        contacts,
        topics,
        needsReply: latest.direction === 'INBOUND',
        hasPinned: sorted.some((m) => Boolean(m.is_pinned)),
        hasPrivate: sorted.some((m) => Boolean(m.is_private)),
        allPrivate: sorted.every((m) => Boolean(m.is_private)),
        hasAttachments: sorted.some((m) => Boolean(m.has_attachments)),
      });
    });

    return list.sort(
      (a, b) => new Date(b.latest.sent_at).getTime() - new Date(a.latest.sent_at).getTime(),
    );
  }, [emails]);

  const availableContacts = useMemo(() => {
    const set = new Set<string>();
    threads.forEach((t) => t.contacts.forEach((c) => set.add(c)));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [threads]);

  const visibleThreads = useMemo(() => {
    return threads.filter((t) => {
      if (onlyUnanswered && !t.needsReply) {
        return false;
      }
      if (topicFilter !== 'ALL' && !t.topics.some((tp) => tp.label === topicFilter)) {
        return false;
      }
      if (contactFilter && !t.contacts.includes(contactFilter)) {
        return false;
      }
      return true;
    });
  }, [threads, onlyUnanswered, topicFilter, contactFilter]);

  useEffect(() => {
    setSelectedThreadKeys({});
    setContactFilter('');
  }, [companyId]);

  useEffect(() => {
    if (visibleThreads.length === 0) {
      setSelectedThreadKey(null);
      return;
    }
    if (!selectedThreadKey || !visibleThreads.some((t) => t.key === selectedThreadKey)) {
      setSelectedThreadKey(visibleThreads[0].key);
    }
  }, [visibleThreads, selectedThreadKey]);

  const activeThread = useMemo(
    () => visibleThreads.find((t) => t.key === selectedThreadKey) || null,
    [visibleThreads, selectedThreadKey],
  );

  const selectedThreadsForActiveCompany = useMemo(() => {
    if (!activeThread) return [];
    return visibleThreads.filter(
      (t) => selectedThreadKeys[t.key] && t.companyId === activeThread.companyId,
    );
  }, [visibleThreads, selectedThreadKeys, activeThread]);

  const selectedEmailIdsForActiveCompany = useMemo(() => {
    const ids: number[] = [];
    for (const t of selectedThreadsForActiveCompany) {
      for (const m of t.messages) {
        if (m.id) ids.push(Number(m.id));
      }
    }
    return ids;
  }, [selectedThreadsForActiveCompany]);

  const totalCheckedCount = useMemo(
    () => visibleThreads.filter((t) => selectedThreadKeys[t.key]).length,
    [visibleThreads, selectedThreadKeys],
  );

  // Native keyboard navigation: J/K or Up/Down to move threads, E to expand/collapse, Esc for mobile back
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        setMobileShowThread(false);
        return;
      }

      if (visibleThreads.length === 0) return;

      const lower = e.key.toLowerCase();
      if (e.key === 'ArrowDown' || lower === 'j') {
        e.preventDefault();
        const idx = visibleThreads.findIndex((t) => t.key === selectedThreadKey);
        const nextIdx = Math.min(visibleThreads.length - 1, idx < 0 ? 0 : idx + 1);
        const nextKey = visibleThreads[nextIdx].key;
        setSelectedThreadKey(nextKey);
        threadRowRefs.current[nextKey]?.scrollIntoView({ block: 'nearest' });
        return;
      }

      if (e.key === 'ArrowUp' || lower === 'k') {
        e.preventDefault();
        const idx = visibleThreads.findIndex((t) => t.key === selectedThreadKey);
        const prevIdx = Math.max(0, idx < 0 ? 0 : idx - 1);
        const prevKey = visibleThreads[prevIdx].key;
        setSelectedThreadKey(prevKey);
        threadRowRefs.current[prevKey]?.scrollIntoView({ block: 'nearest' });
        return;
      }

      if (lower === 'e' && activeThread && activeThread.messages.length > 1) {
        e.preventDefault();
        const allExpanded = activeThread.messages.every(
          (m, idx) => expandedMessages[m.id] ?? idx === 0,
        );
        const next: Record<number, boolean> = {};
        activeThread.messages.forEach((m, idx) => {
          next[m.id] = allExpanded ? idx === 0 : true;
        });
        setExpandedMessages((prev) => ({ ...prev, ...next }));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleThreads, selectedThreadKey, activeThread, expandedMessages]);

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
          <StatusChip label={`${visibleThreads.length} thread(s)`} tone="brand" />
          <StatusChip
            label={
              totalEmails > emails.length
                ? `${emails.length} of ${totalEmails} message(s)`
                : `${totalEmails} message(s)`
            }
            tone="neutral"
          />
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
            value={ownerRepId || repId}
            onChange={(e) => {
              setOwnerRepId('');
              setMinAgeHours('');
              setWindowDays('');
              setRepId(e.target.value);
            }}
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
            onClick={() => {
              setOnlyUnanswered((v) => {
                if (v) {
                  setOwnerRepId('');
                  setMinAgeHours('');
                  setWindowDays('');
                }
                return !v;
              });
            }}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full font-semibold border transition-colors ${
              onlyUnanswered
                ? 'bg-[#FEE2E2] border-[#EF4444] text-[#991B1B]'
                : 'bg-white border-border text-muted hover:text-ink'
            }`}
            title="Show only threads where the customer sent the last email (needs reply)"
          >
            <Clock className="w-3 h-3" />
            Unanswered Only
          </button>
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
          {availableContacts.length > 0 ? (
            <select
              value={contactFilter}
              onChange={(e) => setContactFilter(e.target.value)}
              className="h-7 rounded-full border border-border bg-white px-2.5 text-xs text-body max-w-[180px]"
            >
              <option value="">All Contacts</option>
              {availableContacts.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap pt-2 mt-2 border-t border-border-subtle">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted mr-1">
            Topics:
          </span>
          {TOPIC_OPTIONS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTopicFilter(t)}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                topicFilter === t
                  ? 'bg-brand-solid text-white border-brand-solid'
                  : 'bg-surface-subtle text-muted border-border-subtle hover:text-ink'
              }`}
            >
              {t === 'ALL' ? 'All Topics' : t}
            </button>
          ))}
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
          <div className="px-3 py-2 border-b border-border-subtle bg-surface-muted flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
              Conversations ({visibleThreads.length})
            </span>
            {totalCheckedCount > 0 ? (
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-bold text-brand-text">
                  {totalCheckedCount} selected
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedThreadKeys({})}
                  className="text-muted hover:text-ink underline"
                >
                  Clear
                </button>
              </div>
            ) : (
              <span className="hidden xl:inline text-[10px] text-muted">
                ↑↓ / J K navigate · E expand
              </span>
            )}
          </div>
          <div className="overflow-y-auto divide-y divide-border-subtle flex-1">
            {isLoading ? (
              <div className="divide-y divide-border-subtle">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={`sk-thread-${i}`} className="p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Skeleton className="h-3 w-28" />
                      <Skeleton className="h-2.5 w-14" />
                    </div>
                    <Skeleton className="h-3.5 w-44" />
                    <Skeleton className="h-2.5 w-full" />
                  </div>
                ))}
              </div>
            ) : visibleThreads.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted space-y-1.5">
                <Inbox className="w-6 h-6 mx-auto text-muted/60" />
                <div>No synced customer emails match these filters.</div>
              </div>
            ) : (
              visibleThreads.map((thr) => {
                const active = thr.key === activeThread?.key;
                const checked = Boolean(selectedThreadKeys[thr.key]);
                return (
                  <div
                    key={thr.key}
                    ref={(el) => {
                      threadRowRefs.current[thr.key] = el;
                    }}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedThreadKey(thr.key);
                      setMobileShowThread(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedThreadKey(thr.key);
                        setMobileShowThread(true);
                      }
                    }}
                    className={`w-full text-left p-2.5 transition-colors flex items-start gap-2 cursor-pointer ${
                      active
                        ? 'bg-brand-bg/50 border-l-2 border-brand-solid'
                        : 'hover:bg-surface-subtle'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setSelectedThreadKeys((prev) => ({
                          ...prev,
                          [thr.key]: e.target.checked,
                        }))
                      }
                      aria-label={`Select thread ${thr.subject}`}
                      title="Select thread for AI summary"
                      className="mt-2 rounded border-border shrink-0 cursor-pointer"
                    />

                    <div className="relative shrink-0 mt-0.5">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                          thr.needsReply
                            ? 'bg-[#E0F2FE] text-[#075985]'
                            : 'bg-[#FCE6DC] text-[#9A3D1C]'
                        }`}
                      >
                        {getInitials(thr.companyName)}
                      </div>
                      {thr.needsReply ? (
                        <span
                          className="absolute -left-1 -top-0.5 w-2 h-2 rounded-full bg-[#0284C7] ring-2 ring-white"
                          title="Customer replied last"
                        />
                      ) : null}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-brand-text truncate">
                          {thr.companyName}
                        </span>
                        <span className="text-[10px] text-muted shrink-0">
                          {formatSmartEmailTime(thr.latest.sent_at)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-xs truncate ${
                            thr.needsReply ? 'font-extrabold text-ink' : 'font-semibold text-ink'
                          }`}
                        >
                          {thr.subject}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {thr.hasPrivate ? (
                            <span title="Contains hidden email(s)">
                              <EyeOff className="w-3 h-3 text-[#B45309]" />
                            </span>
                          ) : null}
                          {thr.hasPinned ? <Pin className="w-3 h-3 text-[#D97706]" /> : null}
                          {thr.hasAttachments ? <Paperclip className="w-3 h-3 text-muted" /> : null}
                          <span className="px-1.5 py-0.5 rounded-full bg-surface-muted text-[10px] font-bold text-body">
                            {thr.messages.length}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-muted line-clamp-1">
                        {splitQuotedReply(thr.latest.body_text || thr.latest.snippet || '')
                          .mainText ||
                          thr.latest.snippet ||
                          ''}
                      </div>

                      {thr.topics.length > 0 || thr.contacts.length > 0 || thr.reps.length > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap pt-0.5">
                          {thr.topics.map((tp) => (
                            <StatusChip key={tp.label} label={tp.label} tone={tp.tone} />
                          ))}
                          {thr.contacts.length > 0 || thr.reps.length > 0 ? (
                            <span className="text-[10px] text-muted truncate">
                              {[
                                thr.contacts.length > 0 ? thr.contacts.slice(0, 2).join(', ') : null,
                                thr.reps.length > 0 ? `Reps: ${thr.reps.join(', ')}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
            {!isLoading && visibleThreads.length > 0 ? (
              <div ref={listSentinelRef} className="p-2.5 flex justify-center">
                {fetchingMore ? (
                  <Skeleton className="h-7 w-32 rounded-full" />
                ) : hasMoreEmails ? (
                  <Button
                    variant="outlined"
                    size="sm"
                    onClick={() => void fetchMoreEmails()}
                  >
                    Load 50 more ({Math.max(0, totalEmails - emails.length)} remaining)
                  </Button>
                ) : (
                  <span className="text-[10px] text-muted">All {totalEmails} emails loaded</span>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {/* Right Pane: Full Conversation */}
        <div
          className={`lg:col-span-8 bg-white border border-border-subtle rounded-xl overflow-hidden flex-col max-h-[calc(100vh-210px)] ${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {isLoading ? (
            <div className="p-4 space-y-3">
              <div className="pb-3 border-b border-border-subtle space-y-1.5">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-3 w-36" />
              </div>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={`sk-msg-${i}`} className="p-3 rounded-xl border border-border-subtle space-y-2">
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-3.5 w-40" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-4/5" />
                </div>
              ))}
            </div>
          ) : !activeThread ? (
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
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {isAdmin && activeThread.companyId && activeThread.rawThreadKey ? (
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={async () => {
                        await api.patch('/companies/emails/thread-privacy', {
                          company_id: activeThread.companyId,
                          thread_key: activeThread.rawThreadKey,
                          is_private: !activeThread.allPrivate,
                        });
                        qc.invalidateQueries({ queryKey: ['customer-emails'] });
                        qc.invalidateQueries({
                          queryKey: ['company-detail', activeThread.companyId],
                        });
                        qc.invalidateQueries({
                          queryKey: ['company-emails', activeThread.companyId],
                        });
                      }}
                    >
                      {activeThread.allPrivate ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                      {activeThread.allPrivate ? 'Unhide Thread' : 'Hide Thread'}
                    </Button>
                  ) : null}
                  {activeThread.messages.length > 1 ? (
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() => {
                        const allExpanded = activeThread.messages.every(
                          (m, idx) => expandedMessages[m.id] ?? idx === 0,
                        );
                        const next: Record<number, boolean> = {};
                        activeThread.messages.forEach((m, idx) => {
                          next[m.id] = allExpanded ? idx === 0 : true;
                        });
                        setExpandedMessages((prev) => ({ ...prev, ...next }));
                      }}
                    >
                      {activeThread.messages.every(
                        (m, idx) => expandedMessages[m.id] ?? idx === 0,
                      )
                        ? 'Collapse Older'
                        : 'Expand All'}
                    </Button>
                  ) : null}
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={() => navigate(`/companies?open=${activeThread.companyId}`)}
                  >
                    Open Company
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              <div className="p-4 space-y-2.5 overflow-y-auto flex-1">
                <div className="pb-2.5 border-b border-border-subtle">
                  <EmailAiSummary
                    companyId={activeThread.companyId}
                    companyName={activeThread.companyName}
                    compact
                    selectedEmailIds={selectedEmailIdsForActiveCompany}
                    selectedThreadCount={selectedThreadsForActiveCompany.length}
                    onClearSelection={() => setSelectedThreadKeys({})}
                  />
                </div>
                {activeThread.messages.map((m, idx) => {
                  const isNewest = idx === 0;
                  const msgOpen = expandedMessages[m.id] ?? isNewest;
                  return (
                    <EmailMessageCard
                      key={m.id}
                      message={m}
                      expanded={msgOpen}
                      onToggleExpand={() =>
                        setExpandedMessages((prev) => ({ ...prev, [m.id]: !msgOpen }))
                      }
                      onTogglePin={async () => {
                        await api.patch(`/companies/emails/${m.id}/pin`);
                        qc.invalidateQueries({ queryKey: ['customer-emails'] });
                        qc.invalidateQueries({
                          queryKey: ['company-detail', activeThread.companyId],
                        });
                      }}
                      canTogglePrivacy={isAdmin}
                      onTogglePrivacy={async () => {
                        await api.patch(`/companies/emails/${m.id}/privacy`, {
                          is_private: !m.is_private,
                        });
                        qc.invalidateQueries({ queryKey: ['customer-emails'] });
                        qc.invalidateQueries({
                          queryKey: ['company-detail', activeThread.companyId],
                        });
                        qc.invalidateQueries({
                          queryKey: ['company-emails', activeThread.companyId],
                        });
                      }}
                    />
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
