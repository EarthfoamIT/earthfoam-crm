import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ColumnDef, ColumnFiltersState } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  EyeOff,
  GitMerge,
  Mail,
  Package,
  Paperclip,
  Pin,
  Plus,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import {
  Button,
  DataTable,
  Modal,
  MultiSearchSelect,
  SearchSelect,
  Skeleton,
  SlideOverDrawer,
  StatusChip,
  customerTypeTone,
} from '@/components/ui';
import type { HeaderFilterValue } from '@/components/ui/DataTable';
import { EmailMessageCard } from '@/components/EmailMessageCard';
import { EmailAiSummary } from '@/components/EmailAiSummary';
import { CompanyAiResearch } from '@/components/CompanyAiResearch';
import { formatDate, formatDateTime } from '@/lib/date';
import { normalizeThreadSubject } from '@/lib/emailFormat';

function safeHttpUrl(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return null;
}

function waUrl(raw?: string | null): string | null {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return digits.length >= 7 ? `https://wa.me/${digits}` : null;
}

type DrawerTab = 'overview' | 'emails' | 'opportunities' | 'erp' | 'activity';

export const CompaniesPage: React.FC = () => {
  const { division, user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'DIVISION_ADMIN';
  const canEditCompanies = canAccess(user, 'companies', 'EDIT');
  const canFullCompanies = canAccess(user, 'companies', 'FULL');
  const canViewCampaigns = canAccess(user, 'campaigns', 'VIEW');
  const canExportCampaigns = canAccess(user, 'campaigns', 'EDIT');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(() => {
    const initial: ColumnFiltersState = [];
    const c = searchParams.get('country');
    const r = searchParams.get('region');
    if (c) initial.push({ id: 'country', value: { selected: [c] } as HeaderFilterValue });
    if (r) initial.push({ id: 'region', value: { selected: [r] } as HeaderFilterValue });
    return initial;
  });

  const getPickValue = (colId: string): string => {
    const entry = columnFilters.find((f) => f.id === colId);
    const sel = (entry?.value as HeaderFilterValue | undefined)?.selected;
    return sel && sel.length === 1 ? sel[0] : '';
  };

  const getFilterCsv = (colId: string): string => {
    const entry = columnFilters.find((f) => f.id === colId);
    const sel = (entry?.value as HeaderFilterValue | undefined)?.selected;
    return sel && sel.length > 0 ? sel.filter((v) => v !== '(Empty)').join(',') : '';
  };

  const setPickValue = (colId: string, val: string) => {
    setColumnFilters((prev) => {
      const rest = prev.filter((f) => f.id !== colId);
      return val ? [...rest, { id: colId, value: { selected: [val] } as HeaderFilterValue }] : rest;
    });
  };

  const regionFilter = getPickValue('region');
  const countryFilter = getPickValue('country');
  const typeFilter = getPickValue('customer_type');

  const [accountKindFilter, setAccountKindFilter] = useState<'ALL' | 'BUSINESS' | 'INDIVIDUAL'>('ALL');
  const [selectedId, setSelectedId] = useState<number | null>(
    searchParams.get('open') ? Number(searchParams.get('open')) : null,
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('overview');
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState<any>({});

  // Email tab filters
  const [repFilter, setRepFilter] = useState<string>('ALL');
  const [emailSearch, setEmailSearch] = useState('');
  const [debouncedEmailSearch, setDebouncedEmailSearch] = useState('');
  const [onlyAttachments, setOnlyAttachments] = useState(false);
  const emailSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedEmailSearch(emailSearch.trim()), 300);
    return () => clearTimeout(t);
  }, [emailSearch]);
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const [expandedMessages, setExpandedMessages] = useState<Record<number, boolean>>({});

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<any | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [contactModal, setContactModal] = useState<any | null>(null);
  const [noteText, setNoteText] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dupMatches, setDupMatches] = useState<any[]>([]);

  const [form, setForm] = useState({
    name: '',
    account_kind: 'BUSINESS' as 'BUSINESS' | 'INDIVIDUAL',
    customer_type: 'POTENTIAL',
    customer_category: '',
    brand_name: '',
    country: 'Canada',
    city: '',
    address: '',
    website: '',
    linkedin: '',
    email_domains: '',
    visibility: 'TEAM',
    shared_team_ids: [] as string[],
    shared_user_ids: [] as string[],
    erp_company_id: division || 3,
    initial_amount: '15000',
    contacts: [
      {
        full_name: '',
        title: '',
        role_tag: 'PRIMARY',
        email: '',
        phone: '',
        whatsapp_number: '',
        linkedin: '',
      },
    ],
  });

  useEffect(() => {
    if (!createOpen || form.name.trim().length < 3) {
      setDupMatches([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get(
          `/companies/check-duplicate?name=${encodeURIComponent(form.name.trim())}&division=${form.erp_company_id}`,
        )
        .then((res) => setDupMatches(res.data || []))
        .catch(() => setDupMatches([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [createOpen, form.name, form.erp_company_id]);

  useEffect(() => {
    const c = searchParams.get('country');
    const r = searchParams.get('region');
    setPickValue('country', c || '');
    setPickValue('region', r || '');
  }, [searchParams]);

  useEffect(() => {
    setColumnFilters([]);
    setAccountKindFilter('ALL');
  }, [division]);

  const { data: countries = [] } = useQuery({
    queryKey: ['countries'],
    queryFn: async () => (await api.get('/countries')).data,
  });

  const { data: users = [] } = useQuery({
    queryKey: ['crm-users'],
    queryFn: async () => (await api.get('/users')).data,
  });

  const { data: teams = [] } = useQuery({
    queryKey: ['crm-teams'],
    queryFn: async () => (await api.get('/teams')).data,
  });

  const { data: slLocations } = useQuery({
    queryKey: ['sl-locations'],
    staleTime: Infinity,
    queryFn: async () => (await api.get('/sl-locations')).data,
  });

  const provinceFilter = searchParams.get('province') || '';
  const districtFilter = searchParams.get('district') || '';
  const cityFilter = searchParams.get('city') || '';

  const {
    data: companies = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['companies', division, debouncedSearch, provinceFilter, districtFilter, cityFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (division) params.set('division', String(division));
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (provinceFilter) params.set('province', provinceFilter);
      if (districtFilter) params.set('district', districtFilter);
      if (cityFilter) params.set('city', cityFilter);
      return (await api.get(`/companies?${params.toString()}`)).data;
    },
  });

  const { data: detail, isLoading: detailLoading } = useQuery({
    queryKey: ['company-detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => (await api.get(`/companies/${selectedId}`)).data,
  });

  const {
    data: emailPages,
    isLoading: emailsLoading,
    isFetchingNextPage: fetchingMoreEmails,
    hasNextPage: hasMoreEmails,
    fetchNextPage: fetchMoreEmails,
  } = useInfiniteQuery({
    queryKey: [
      'company-emails',
      selectedId,
      repFilter,
      debouncedEmailSearch,
      onlyAttachments,
    ],
    enabled: Boolean(selectedId && drawerTab === 'emails'),
    initialPageParam: 0,
    queryFn: async ({ pageParam = 0 }) => {
      const p = new URLSearchParams({
        paginated: 'true',
        companyId: String(selectedId),
        limit: '20',
        offset: String(pageParam),
      });
      if (repFilter !== 'ALL') p.set('repName', repFilter);
      if (debouncedEmailSearch) p.set('search', debouncedEmailSearch);
      if (onlyAttachments) p.set('onlyAttachments', 'true');
      return (await api.get(`/companies/emails?${p.toString()}`)).data;
    },
    getNextPageParam: (lastPage: any) => (lastPage?.hasMore ? lastPage.nextOffset : undefined),
  });

  useEffect(() => {
    if (drawerTab !== 'emails' || !hasMoreEmails || fetchingMoreEmails) return;
    const el = emailSentinelRef.current;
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
  }, [drawerTab, hasMoreEmails, fetchingMoreEmails, fetchMoreEmails]);

  const { data: erpSamples } = useQuery({
    queryKey: ['company-erp-samples', selectedId],
    enabled: Boolean(selectedId && drawerTab === 'erp'),
    queryFn: async () => (await api.get(`/companies/${selectedId}/erp-samples`)).data,
  });

  const { data: companyEvents = [] } = useQuery({
    queryKey: ['company-upcoming-events', detail?.company?.country],
    enabled: Boolean(detail?.company?.country),
    queryFn: async () =>
      (await api.get(`/events/company/${encodeURIComponent(detail.company.country)}`)).data,
  });

  useEffect(() => {
    if (detail?.company) {
      setEditForm({
        ...detail.company,
        shared_team_ids: (detail.access || [])
          .filter((a: any) => a.team_id)
          .map((a: any) => String(a.team_id)),
        shared_user_ids: (detail.access || [])
          .filter((a: any) => a.user_id)
          .map((a: any) => String(a.user_id)),
      });
    }
  }, [detail]);

  const uniqueRegions = useMemo(
    () => Array.from(new Set(countries.map((c: any) => c.region).filter(Boolean))) as string[],
    [countries],
  );

  const displayedCompanies = useMemo(() => {
    let list = companies;
    if (accountKindFilter !== 'ALL') {
      list = list.filter((c: any) => (c.account_kind || 'BUSINESS') === accountKindFilter);
    }
    if (onlyMine && user?.id) {
      const uid = Number(user.id);
      list = list.filter(
        (c: any) => Number(c.sales_person_id) === uid || Number(c.account_holder_id) === uid,
      );
    }
    return list;
  }, [companies, accountKindFilter, onlyMine, user?.id]);

  const regionOptions = useMemo(
    () => uniqueRegions.map((r) => ({ value: r, label: r })),
    [uniqueRegions],
  );
  const countryOptions = useMemo(
    () => countries.map((c: any) => ({ value: c.country, label: c.country, sublabel: c.region })),
    [countries],
  );
  const selectedRegions = useMemo(() => {
    const entry = columnFilters.find((f) => f.id === 'region');
    const sel = (entry?.value as HeaderFilterValue | undefined)?.selected;
    return (sel || []).filter((v) => v !== '(Empty)');
  }, [columnFilters]);
  const toolbarCountryOptions = useMemo(() => {
    const list =
      selectedRegions.length > 0
        ? countries.filter((c: any) => selectedRegions.includes(c.region))
        : countries;
    return list.map((c: any) => ({ value: c.country, label: c.country, sublabel: c.region }));
  }, [countries, selectedRegions]);
  const slCityOptions = useMemo(() => {
    const list: any[] = slLocations?.cities || [];
    return list.map((c: any) => ({
      value: c.city,
      label: c.city,
      sublabel: `${c.district} · ${c.province} Province`,
    }));
  }, [slLocations]);

  const isLocalOnly =
    division === 7 || (user?.role !== 'SUPER_ADMIN' && user?.erp_company_id === 7);

  const userOptions = useMemo(
    () => users.map((u: any) => ({ value: String(u.id), label: u.full_name, sublabel: u.email })),
    [users],
  );
  const teamOptions = useMemo(
    () => teams.map((t: any) => ({ value: String(t.id), label: t.name, sublabel: t.region || '' })),
    [teams],
  );
  const typeOptions = useMemo(
    () => [
      { value: 'POTENTIAL', label: 'Potential' },
      { value: 'SAMPLE', label: 'Sample' },
      { value: 'CURRENT', label: 'Current' },
      { value: 'INACTIVE', label: 'Inactive' },
      { value: 'CLOSED', label: 'Closed' },
    ],
    [],
  );

  const loadedEmails = useMemo(
    () => (emailPages?.pages || []).flatMap((p: any) => p?.items || []),
    [emailPages],
  );
  const totalMatchingEmails = Number(
    emailPages?.pages?.[0]?.total ?? detail?.email_count ?? loadedEmails.length,
  );

  // Group loaded paginated emails by thread_key
  const { repTabs, pinnedEmails, threads } = useMemo(() => {
    const repsFromMeta: Array<[string, number]> = (detail?.email_reps || []).map((r: any) => [
      String(r.rep_name || 'Synced Mail'),
      Number(r.count || 0),
    ]);

    const pinned = detail?.pinned_emails || [];

    const byThread = new Map<string, any[]>();
    for (const e of loadedEmails) {
      const key = e.thread_key || `single-${e.id}`;
      if (!byThread.has(key)) byThread.set(key, []);
      byThread.get(key)!.push(e);
    }

    const threadList = Array.from(byThread.entries()).map(([key, msgs]) => {
      const sortedDesc = [...msgs].sort(
        (a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime(),
      );
      const latest = sortedDesc[0];
      const reps = Array.from(new Set(sortedDesc.map((m) => m.rep_name).filter(Boolean)));
      const hasAtt = sortedDesc.some((m) => m.has_attachments);
      return {
        key,
        subject: normalizeThreadSubject(latest.subject),
        latest,
        messages: sortedDesc,
        reps,
        hasAtt,
      };
    });

    threadList.sort(
      (a, b) => new Date(b.latest.sent_at).getTime() - new Date(a.latest.sent_at).getTime(),
    );

    return {
      repTabs: repsFromMeta,
      pinnedEmails: pinned,
      threads: threadList,
    };
  }, [loadedEmails, detail?.email_reps, detail?.pinned_emails]);

  const columns = useMemo<ColumnDef<any, any>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Company Name',
        cell: ({ row }) => (
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-ink">{row.original.name}</span>
              {row.original.account_kind === 'INDIVIDUAL' ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-surface-subtle text-muted font-semibold border border-border-subtle">
                  Individual
                </span>
              ) : null}
            </div>
            {row.original.erp_customer_id ? (
              <div className="text-[10px] text-muted">ERP ID: {row.original.erp_customer_id}</div>
            ) : null}
            {row.original.matched_contacts ? (
              <div className="text-[10px] text-brand-text font-medium">
                Contact match: {row.original.matched_contacts}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        id: 'customer_type',
        accessorKey: 'customer_type',
        header: 'Type',
        cell: ({ getValue }) => (
          <StatusChip label={String(getValue() || '')} tone={customerTypeTone(getValue())} />
        ),
      },
      { id: 'country', accessorKey: 'country', header: 'Country', cell: ({ getValue }) => getValue() || '—' },
      { id: 'region', accessorKey: 'region', header: 'Region', cell: ({ getValue }) => getValue() || '—' },
      { id: 'city', accessorKey: 'city', header: 'City', cell: ({ getValue }) => getValue() || '—' },
      {
        id: 'customer_category',
        accessorKey: 'customer_category',
        header: 'Category',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'sales_person_name',
        accessorKey: 'sales_person_name',
        header: 'Sales Person',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'account_holder_name',
        accessorKey: 'account_holder_name',
        header: 'Account Holder',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'contact_count',
        accessorKey: 'contact_count',
        header: 'Contacts',
        cell: ({ getValue }) => <span className="font-semibold">{getValue() || 0}</span>,
      },
      {
        id: 'last_interacted_at',
        accessorKey: 'last_interacted_at',
        header: 'Last Interacted',
        cell: ({ getValue }) => formatDate(getValue()),
      },
      {
        id: 'interaction_count',
        accessorKey: 'interaction_count',
        header: 'Interactions',
        cell: ({ getValue }) => <span className="font-semibold">{Number(getValue() || 0)}</span>,
      },
      {
        id: 'interactive_days',
        accessorKey: 'interactive_days',
        header: 'Interactive Days',
        cell: ({ getValue }) => `${Number(getValue() || 0)}d`,
      },
      {
        id: 'inactive_days',
        accessorKey: 'inactive_days',
        header: 'Inactive Days',
        cell: ({ getValue }) => {
          const v = getValue();
          if (v === null || v === undefined) return '—';
          const d = Number(v);
          return (
            <span
              className={
                d >= 90
                  ? 'text-[#B42318] font-bold'
                  : d >= 30
                    ? 'text-[#92400E] font-semibold'
                    : 'text-muted'
              }
            >
              {d}d
            </span>
          );
        },
      },
      {
        id: 'open_opp_usd',
        accessorKey: 'open_opp_usd',
        header: 'Pipeline (USD)',
        cell: ({ getValue }) => `$${Number(getValue() || 0).toLocaleString()}`,
      },
      {
        id: 'visibility',
        accessorKey: 'visibility',
        header: 'Visibility',
        cell: ({ getValue }) => <StatusChip label={String(getValue() || 'TEAM')} tone="neutral" />,
      },
    ],
    [],
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const filledContacts = form.contacts.filter((c) => c.full_name.trim());
    for (const c of filledContacts) {
      if (!c.email.trim() && !c.phone.trim() && !c.whatsapp_number?.trim()) {
        setFormError(
          `Contact "${c.full_name}" requires an email, phone, or WhatsApp number.`,
        );
        return;
      }
    }
    setSaving(true);
    try {
      await api.post('/companies', {
        name: form.name,
        account_kind: form.account_kind,
        customer_type: form.customer_type,
        customer_category: form.customer_category,
        brand_name: form.brand_name,
        country: form.country,
        city: form.city,
        address: form.address,
        website: form.account_kind === 'INDIVIDUAL' ? '' : form.website,
        linkedin: form.linkedin,
        email_domains: form.account_kind === 'INDIVIDUAL' ? '' : form.email_domains,
        visibility: form.visibility,
        shared_team_ids: form.shared_team_ids.map(Number),
        shared_user_ids: form.shared_user_ids.map(Number),
        erp_company_id: Number(form.erp_company_id),
        initial_amount: Number(form.initial_amount || 0),
        contacts:
          form.account_kind === 'INDIVIDUAL' &&
          filledContacts.length === 0 &&
          (form.contacts[0]?.email.trim() ||
            form.contacts[0]?.phone.trim() ||
            form.contacts[0]?.whatsapp_number?.trim())
            ? [
                {
                  full_name: form.name.trim(),
                  title: '',
                  role_tag: 'PRIMARY',
                  email: form.contacts[0].email.trim(),
                  phone: form.contacts[0].phone.trim(),
                  whatsapp_number: form.contacts[0].whatsapp_number?.trim() || '',
                  linkedin: form.contacts[0].linkedin?.trim() || '',
                },
              ]
            : filledContacts,
      });
      setCreateOpen(false);
      setDupMatches([]);
      setForm((prev) => ({
        ...prev,
        name: '',
        customer_category: '',
        brand_name: '',
        city: '',
        address: '',
        website: '',
        linkedin: '',
        email_domains: '',
        contacts: [
          {
            full_name: '',
            title: '',
            role_tag: 'PRIMARY',
            email: '',
            phone: '',
            whatsapp_number: '',
            linkedin: '',
          },
        ],
      }));
      qc.invalidateQueries({ queryKey: ['companies'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    } catch (err: any) {
      setFormError(err?.response?.data?.message || 'Failed to create company.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCompanyEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setFormError('');
    setSaving(true);
    try {
      await api.patch(`/companies/${selectedId}`, {
        name: editForm.name,
        account_kind: editForm.account_kind || 'BUSINESS',
        customer_type: editForm.customer_type,
        customer_category: editForm.customer_category,
        brand_name: editForm.brand_name,
        country: editForm.country,
        region: editForm.region,
        city: editForm.city,
        address: editForm.address,
        website: editForm.website,
        linkedin: editForm.linkedin,
        email_domains: editForm.email_domains,
        sales_person_id: editForm.sales_person_id || null,
        account_holder_id: editForm.account_holder_id || null,
        visibility: editForm.visibility,
        notes: editForm.notes,
        shared_team_ids: (editForm.shared_team_ids || []).map(Number),
        shared_user_ids: (editForm.shared_user_ids || []).map(Number),
      });
      setEditMode(false);
      qc.invalidateQueries({ queryKey: ['company-detail', selectedId] });
      qc.invalidateQueries({ queryKey: ['companies'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    } catch (err: any) {
      setFormError(err?.response?.data?.message || 'Failed to update company.');
    } finally {
      setSaving(false);
    }
  };

  const handleSoftDeleteCompany = async () => {
    if (!selectedId || !detail?.company) return;
    if (!window.confirm(`Soft-delete "${detail.company.name}"?`)) return;
    await api.delete(`/companies/${selectedId}`);
    setSelectedId(null);
    qc.invalidateQueries({ queryKey: ['companies'] });
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactModal) return;
    setSaving(true);
    try {
      if (contactModal.id) {
        await api.patch(`/contacts/${contactModal.id}`, contactModal);
      } else {
        await api.post('/contacts', { ...contactModal, company_id: selectedId });
      }
      setContactModal(null);
      qc.invalidateQueries({ queryKey: ['company-detail', selectedId] });
      qc.invalidateQueries({ queryKey: ['companies'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContact = async (contactId: number) => {
    if (!window.confirm('Soft-delete this contact?')) return;
    await api.delete(`/contacts/${contactId}`);
    qc.invalidateQueries({ queryKey: ['company-detail', selectedId] });
    qc.invalidateQueries({ queryKey: ['contacts'] });
  };

  const handleExportList = async () => {
    const res = await api.post(
      '/campaigns/export-excel',
      {
        division,
        region: getFilterCsv('region'),
        country: getFilterCsv('country'),
        customerType: getFilterCsv('customer_type'),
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

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() || !selectedId) return;
    await api.post('/activities', {
      company_id: selectedId,
      activity_type: 'NOTE',
      subject: 'Note',
      body: noteText.trim(),
    });
    setNoteText('');
    qc.invalidateQueries({ queryKey: ['company-detail', selectedId] });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">Companies &amp; Prospects</h1>
          <p className="text-[11px] text-muted">
            {displayedCompanies.length} account(s) · Drag column grip handles to reorder directly
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {canFullCompanies ? (
            <Button
              variant="outlined"
              size="sm"
              onClick={() => {
                setImportResult(null);
                setImportFile(null);
                setImportOpen(true);
              }}
            >
              <Upload className="w-3.5 h-3.5" />
              Import Excel
            </Button>
          ) : null}
          {canExportCampaigns ? (
            <Button variant="outlined" size="sm" onClick={handleExportList}>
              <Download className="w-3.5 h-3.5" />
              Export Email List
            </Button>
          ) : null}
          {canViewCampaigns ? (
            <Button
              variant="tonal"
              size="sm"
              onClick={() =>
                navigate(
                  `/campaigns?country=${encodeURIComponent(getFilterCsv('country'))}&region=${encodeURIComponent(getFilterCsv('region'))}&type=${encodeURIComponent(getFilterCsv('customer_type'))}`,
                )
              }
            >
              <Mail className="w-3.5 h-3.5" />
              Bulk Email Filtered
            </Button>
          ) : null}
          {canEditCompanies ? (
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              New Prospect / Company
            </Button>
          ) : null}
        </div>
      </div>

      <DataTable
        screenKey="companies"
        data={displayedCompanies}
        columns={columns}
        loading={isLoading || (isFetching && companies.length === 0)}
        error={isError}
        onRetry={() => refetch()}
        columnFilters={columnFilters}
        onColumnFiltersChange={setColumnFilters}
        onRowClick={(row) => {
          setEditMode(false);
          setDrawerTab('overview');
          setRepFilter('ALL');
          setSelectedId(row.id);
        }}
        toolbarExtra={
          <>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, person, phone, city, category..."
              className="h-7 rounded-full border border-border px-3 text-xs bg-surface-subtle focus:outline-none focus:border-brand w-56"
            />
            {division === 7 || companies.some((c: any) => c.account_kind === 'INDIVIDUAL') ? (
              <div className="inline-flex items-center rounded-full border border-border bg-surface-subtle p-0.5 text-xs">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'BUSINESS', label: 'Business' },
                    { id: 'INDIVIDUAL', label: 'Individual' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAccountKindFilter(opt.id)}
                    className={`h-6 px-2.5 rounded-full transition-colors ${
                      accountKindFilter === opt.id
                        ? 'bg-white text-ink font-semibold shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : null}
            {provinceFilter || districtFilter || cityFilter ? (
              <button
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete('province');
                  next.delete('district');
                  next.delete('city');
                  setSearchParams(next, { replace: true });
                }}
                className="inline-flex items-center gap-1 h-7 rounded-full bg-brand-bg text-brand-text px-2.5 text-xs font-bold hover:opacity-90"
              >
                <span>
                  {[
                    provinceFilter ? `Province: ${provinceFilter}` : '',
                    districtFilter ? `District: ${districtFilter}` : '',
                    cityFilter ? `City: ${cityFilter}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span aria-hidden="true">×</span>
              </button>
            ) : null}
            <button
              type="button"
              aria-pressed={onlyMine}
              onClick={() => setOnlyMine((v) => !v)}
              title="Show only companies where you are the Sales Person or Account Holder"
              className={`inline-flex items-center gap-1 h-7 rounded-full border px-2.5 text-xs transition-colors ${
                onlyMine
                  ? 'bg-brand-soft text-brand-text border-brand/40 font-semibold'
                  : 'bg-surface-subtle text-muted border-border hover:text-ink'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              My Companies
            </button>
            <SearchSelect
              size="sm"
              value={regionFilter}
              onChange={(val) => {
                setColumnFilters((prev) => {
                  const currentCountryEntry = prev.find((f) => f.id === 'country');
                  const currentCountrySel = (
                    currentCountryEntry?.value as HeaderFilterValue | undefined
                  )?.selected;
                  const keepCountry =
                    !val ||
                    !currentCountrySel ||
                    currentCountrySel.some((cname) =>
                      countries.some((c: any) => c.country === cname && c.region === val),
                    );
                  const rest = prev.filter(
                    (f) => f.id !== 'region' && (keepCountry || f.id !== 'country'),
                  );
                  if (!keepCountry && searchParams.get('country')) {
                    setSearchParams({});
                  }
                  return val
                    ? [...rest, { id: 'region', value: { selected: [val] } as HeaderFilterValue }]
                    : rest;
                });
              }}
              options={regionOptions}
              placeholder="All Regions"
              className="w-36"
            />
            <SearchSelect
              size="sm"
              value={countryFilter}
              onChange={(val) => {
                setPickValue('country', val);
                setSearchParams(val ? { country: val } : {});
              }}
              options={toolbarCountryOptions}
              placeholder="All Countries"
              className="w-40"
            />
            <SearchSelect
              size="sm"
              value={typeFilter}
              onChange={(val) => setPickValue('customer_type', val)}
              options={typeOptions}
              placeholder="All Types"
              className="w-32"
            />
          </>
        }
      />

      {/* Slide-Over Company Detail Drawer */}
      <SlideOverDrawer
        open={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setEditMode(false);
          if (searchParams.get('open')) setSearchParams({});
        }}
        title={detail?.company?.name || 'Loading...'}
        subtitle={
          detail?.company
            ? `${[detail.company.city, detail.company.country, detail.company.region].filter(Boolean).join(' · ')}`
            : ''
        }
        headerActions={
          detail?.company ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              {(() => {
                const rowMatch = companies.find((c: any) => Number(c.id) === Number(selectedId));
                const days = rowMatch?.inactive_days;
                if (days === null || days === undefined) {
                  return <StatusChip label="No contact yet" tone="neutral" />;
                }
                const label =
                  days === 0
                    ? 'Last contact: Today'
                    : days === 1
                      ? 'Last contact: 1d ago'
                      : `Last contact: ${days}d ago`;
                const tone = days >= 45 ? 'warning' : days <= 7 ? 'success' : 'neutral';
                return <StatusChip label={label} tone={tone} />;
              })()}
              <StatusChip
                label={detail.company.customer_type}
                tone={customerTypeTone(detail.company.customer_type)}
              />
              {detail.company.account_kind === 'INDIVIDUAL' ? (
                <StatusChip label="Individual" tone="info" />
              ) : null}
              {canEditCompanies && detail.company.customer_type !== 'CURRENT' ? (
                <Button variant="tonal" size="sm" onClick={() => setPromoteOpen(true)}>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Promote
                </Button>
              ) : null}
              {canFullCompanies ? (
                <Button
                  variant="outlined"
                  size="sm"
                  onClick={() => {
                    setMergeTargetId('');
                    setMergeOpen(true);
                  }}
                  title="Merge duplicate into another company"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  Merge
                </Button>
              ) : null}
              {canEditCompanies && detail.company.account_kind === 'INDIVIDUAL' && !editMode ? (
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() => {
                    setEditForm((prev: any) => ({ ...prev, account_kind: 'BUSINESS' }));
                    setDrawerTab('overview');
                    setEditMode(true);
                  }}
                  title="Upgrade this Individual account into a Business company"
                >
                  Convert to Business
                </Button>
              ) : null}
              {canEditCompanies ? (
                <Button
                  variant="outlined"
                  size="sm"
                  onClick={() => {
                    if (editMode && detail?.company) {
                      setEditForm({
                        ...detail.company,
                        shared_team_ids: (detail.access || [])
                          .filter((a: any) => a.team_id)
                          .map((a: any) => String(a.team_id)),
                        shared_user_ids: (detail.access || [])
                          .filter((a: any) => a.user_id)
                          .map((a: any) => String(a.user_id)),
                      });
                      setFormError('');
                    }
                    setEditMode((v) => !v);
                  }}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {editMode ? 'Cancel' : 'Edit'}
                </Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {detail?.company ? (
          <div className="space-y-4">
            {companyEvents.length > 0 ? (
              <div className="p-2.5 rounded-xl bg-brand-soft/60 border border-brand/30 flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarDays className="w-4 h-4 text-brand-text shrink-0" />
                  <div className="min-w-0">
                    <span className="font-bold text-ink">{companyEvents[0].title}</span>{' '}
                    <span className="text-muted">
                      ({companyEvents[0].country === 'GLOBAL' ? 'Global' : companyEvents[0].country} ·{' '}
                      {companyEvents[0].days_until <= 0
                        ? 'Today'
                        : `in ${companyEvents[0].days_until}d`}
                      )
                    </span>
                  </div>
                </div>
                {canViewCampaigns ? (
                  <button
                    type="button"
                    onClick={() => {
                      const p = new URLSearchParams();
                      if (detail.company.country) p.set('country', detail.company.country);
                      if (companyEvents[0].title) {
                        p.set('event', companyEvents[0].title);
                      }
                      if (companyEvents[0].suggested_subject) {
                        p.set('subject', companyEvents[0].suggested_subject);
                      }
                      navigate(`/campaigns?${p.toString()}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-brand/40 text-[11px] font-semibold text-brand-text hover:bg-brand-bg shrink-0"
                  >
                    <Mail className="w-3 h-3" />
                    Prepare Greeting
                  </button>
                ) : null}
              </div>
            ) : null}
            {/* Drawer Tabs */}
            <div className="flex items-center gap-1 border-b border-border-subtle pb-2 overflow-x-auto">
              {[
                { id: 'overview', label: `Overview & Contacts (${detail.contacts?.length || 0})` },
                { id: 'emails', label: `Emails (${detail.email_count ?? 0})` },
                { id: 'opportunities', label: `Opportunities (${detail.opportunities?.length || 0})` },
                { id: 'erp', label: 'ERP & Samples' },
                { id: 'activity', label: `Activity (${detail.activities?.length || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setDrawerTab(t.id as DrawerTab)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                    drawerTab === t.id
                      ? 'bg-brand-solid text-white'
                      : 'text-muted hover:bg-surface-muted'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {drawerTab === 'overview' ? (
              editMode ? (
                <form onSubmit={handleSaveCompanyEdit} className="space-y-3 text-xs">
                  {formError ? (
                    <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] font-semibold">
                      {formError}
                    </div>
                  ) : null}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="font-bold text-ink block mb-1">Account Type</label>
                      <div className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5">
                        {(['BUSINESS', 'INDIVIDUAL'] as const).map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setEditForm({ ...editForm, account_kind: k })}
                            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                              (editForm.account_kind || 'BUSINESS') === k
                                ? 'bg-white text-ink shadow-sm'
                                : 'text-muted hover:text-ink'
                            }`}
                          >
                            {k === 'BUSINESS' ? 'Business' : 'Individual'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="font-bold text-ink block mb-1">
                        {editForm.account_kind === 'INDIVIDUAL' ? 'Full Name' : 'Company Name'}
                      </label>
                      <input
                        required
                        value={editForm.name || ''}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Customer Type</label>
                      <select
                        value={editForm.customer_type || 'POTENTIAL'}
                        onChange={(e) => setEditForm({ ...editForm, customer_type: e.target.value })}
                        className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                      >
                        <option value="POTENTIAL">Potential</option>
                        <option value="SAMPLE">Sample</option>
                        <option value="CURRENT">Current</option>
                        <option value="INACTIVE">Inactive</option>
                        <option value="CLOSED">Closed</option>
                      </select>
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Country</label>
                      <SearchSelect
                        value={editForm.country || ''}
                        onChange={(val) => {
                          const found = countries.find((c: any) => c.country === val);
                          setEditForm({
                            ...editForm,
                            country: val,
                            region: found?.region || editForm.region,
                          });
                        }}
                        options={countryOptions}
                        placeholder="Select country..."
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">City</label>
                      {Number(detail.company.erp_company_id) === 7 ||
                      detail.company.country === 'Sri Lanka' ? (
                        <SearchSelect
                          value={editForm.city || ''}
                          onChange={(val) => setEditForm({ ...editForm, city: val })}
                          options={slCityOptions}
                          placeholder="Select Sri Lanka city..."
                        />
                      ) : (
                        <input
                          value={editForm.city || ''}
                          onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                          className="w-full h-8 rounded-lg border border-border px-2.5"
                        />
                      )}
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Corporate Email Domains</label>
                      <input
                        value={editForm.email_domains || ''}
                        onChange={(e) => setEditForm({ ...editForm, email_domains: e.target.value })}
                        placeholder="e.g. company.com, company.ca"
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="font-bold text-ink block mb-1">Address</label>
                      <input
                        value={editForm.address || ''}
                        onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                        placeholder="Street address..."
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Category</label>
                      <input
                        value={editForm.customer_category || ''}
                        onChange={(e) =>
                          setEditForm({ ...editForm, customer_category: e.target.value })
                        }
                        placeholder="e.g. Hotel, Villa, Mattress Brand"
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Brand Name</label>
                      <input
                        value={editForm.brand_name || ''}
                        onChange={(e) => setEditForm({ ...editForm, brand_name: e.target.value })}
                        placeholder="e.g. Brand / Chain name"
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Website</label>
                      <input
                        value={editForm.website || ''}
                        onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                        placeholder="https://..."
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Company LinkedIn</label>
                      <input
                        value={editForm.linkedin || ''}
                        onChange={(e) => setEditForm({ ...editForm, linkedin: e.target.value })}
                        placeholder="https://linkedin.com/company/..."
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Sales Person</label>
                      <SearchSelect
                        value={editForm.sales_person_id ? String(editForm.sales_person_id) : ''}
                        onChange={(val) => setEditForm({ ...editForm, sales_person_id: val })}
                        options={userOptions}
                        placeholder="Unassigned"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">Account Holder</label>
                      <SearchSelect
                        value={editForm.account_holder_id ? String(editForm.account_holder_id) : ''}
                        onChange={(val) => setEditForm({ ...editForm, account_holder_id: val })}
                        options={userOptions}
                        placeholder="Unassigned"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="font-bold text-ink block mb-1">Visibility</label>
                      <select
                        value={editForm.visibility === 'INDIVIDUALS' ? 'TEAM' : editForm.visibility || 'TEAM'}
                        onChange={(e) => setEditForm({ ...editForm, visibility: e.target.value })}
                        className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                      >
                        <option value="ALL">Everyone</option>
                        <option value="TEAM">Teams &amp; People</option>
                        <option value="PRIVATE">Private (Assigned Only)</option>
                      </select>
                    </div>
                    {editForm.visibility === 'TEAM' || editForm.visibility === 'INDIVIDUALS' ? (
                      <>
                        <div className="sm:col-span-2">
                          <label className="font-bold text-ink block mb-1">
                            Teams (pick 1 or more)
                          </label>
                          <MultiSearchSelect
                            values={editForm.shared_team_ids || []}
                            onChange={(vals) =>
                              setEditForm({ ...editForm, shared_team_ids: vals })
                            }
                            options={teamOptions}
                            placeholder="Select teams..."
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="font-bold text-ink block mb-1">
                            People (pick 1 or more)
                          </label>
                          <MultiSearchSelect
                            values={editForm.shared_user_ids || []}
                            onChange={(vals) =>
                              setEditForm({ ...editForm, shared_user_ids: vals })
                            }
                            options={userOptions}
                            placeholder="Search and select people..."
                          />
                        </div>
                      </>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-border-subtle">
                    {canFullCompanies ? (
                      <Button type="button" variant="danger" size="sm" onClick={handleSoftDeleteCompany}>
                        <Trash2 className="w-3.5 h-3.5" />
                        Soft Delete
                      </Button>
                    ) : (
                      <span />
                    )}
                    <Button type="submit" variant="primary" size="sm" loading={saving}>
                      Save Company
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-surface-subtle p-3 rounded-xl border border-border-subtle text-xs">
                    <div>
                      <div className="text-muted font-semibold">Sales Person</div>
                      <div className="font-bold text-ink">{detail.company.sales_person_name || '—'}</div>
                    </div>
                    <div>
                      <div className="text-muted font-semibold">Account Holder</div>
                      <div className="font-bold text-ink">{detail.company.account_holder_name || '—'}</div>
                    </div>
                    <div>
                      <div className="text-muted font-semibold">ERP Customer ID</div>
                      <div className="font-bold text-ink">
                        {detail.company.erp_customer_id || 'Not promoted yet'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted font-semibold">Visibility</div>
                      <div className="font-bold text-ink">
                        {detail.company.visibility === 'ALL'
                          ? 'Everyone'
                          : detail.company.visibility === 'PRIVATE'
                            ? 'Private'
                            : 'Teams & People'}
                      </div>
                      {detail.access?.length > 0 ? (
                        <div className="text-[10px] text-brand-text mt-0.5">
                          {detail.access
                            .map((a: any) => a.team_name || a.user_name)
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      ) : null}
                    </div>
                    <div>
                      <div className="text-muted font-semibold">Domains</div>
                      <div className="font-bold text-ink truncate">
                        {detail.company.email_domains || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted font-semibold">Website</div>
                      <div className="font-bold text-brand-text truncate">
                        {safeHttpUrl(detail.company.website) ? (
                          <a
                            href={safeHttpUrl(detail.company.website)!}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:underline"
                          >
                            {detail.company.website}
                          </a>
                        ) : (
                          '—'
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted font-semibold">LinkedIn</div>
                      <div className="font-bold text-brand-text truncate">
                        {safeHttpUrl(detail.company.linkedin) ? (
                          <a
                            href={safeHttpUrl(detail.company.linkedin)!}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:underline"
                          >
                            View Profile
                          </a>
                        ) : (
                          '—'
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted font-semibold">Category / Brand</div>
                      <div className="font-bold text-ink truncate">
                        {[detail.company.customer_category, detail.company.brand_name]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </div>
                    </div>
                    <div className="col-span-2">
                      <div className="text-muted font-semibold">Address</div>
                      <div className="font-semibold text-ink break-words">
                        {[
                          detail.company.address,
                          detail.company.city,
                          detail.company.district ? `${detail.company.district} District` : '',
                          detail.company.province ? `${detail.company.province} Province` : '',
                        ]
                          .filter(Boolean)
                          .join(', ') || '—'}
                      </div>
                    </div>
                  </div>

                  {/* AI Company Research & ICP Fit */}
                  <CompanyAiResearch
                    companyId={detail.company.id}
                    companyDivision={detail.company.erp_company_id}
                    companyName={detail.company.name}
                    companyWebsite={detail.company.website}
                    companyCountry={detail.company.country}
                    primaryEmail={detail.contacts?.find((c: any) => c.email)?.email || null}
                    primaryWhatsapp={
                      detail.contacts?.find((c: any) => c.whatsapp_number)?.whatsapp_number ||
                      detail.contacts?.find((c: any) => c.phone)?.phone ||
                      null
                    }
                    canEditContacts={canAccess(user, 'people', 'EDIT')}
                    canEditCompany={canEditCompanies}
                  />

                  {/* Contacts CRUD */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-muted">
                        Contacts ({detail.contacts?.length || 0})
                      </h4>
                      {canEditCompanies ? (
                        <Button
                          variant="tonal"
                          size="sm"
                          onClick={() =>
                            setContactModal({
                              full_name: '',
                              title: '',
                              email: '',
                              phone: '',
                              whatsapp_number: '',
                              linkedin: '',
                              role_tag: 'PRIMARY',
                              do_not_email: 0,
                            })
                          }
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          Add Contact
                        </Button>
                      ) : null}
                    </div>
                    <div className="space-y-1.5">
                      {(detail.contacts || []).map((ct: any) => (
                        <div
                          key={ct.id}
                          className="p-2.5 rounded-xl border border-border-subtle flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-ink truncate">
                              {ct.full_name}{' '}
                              {ct.title ? (
                                <span className="font-normal text-muted">· {ct.title}</span>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-muted flex items-center gap-2 flex-wrap">
                              {ct.email ? <span>{ct.email}</span> : null}
                              {ct.phone ? <span>· {ct.phone}</span> : null}
                              {waUrl(ct.whatsapp_number) ? (
                                <a
                                  href={waUrl(ct.whatsapp_number)!}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[#067647] font-semibold hover:underline"
                                >
                                  WhatsApp: {ct.whatsapp_number}
                                </a>
                              ) : null}
                              {safeHttpUrl(ct.linkedin) ? (
                                <a
                                  href={safeHttpUrl(ct.linkedin)!}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-brand-text font-semibold hover:underline"
                                >
                                  LinkedIn
                                </a>
                              ) : null}
                              {!ct.email && !ct.phone && !ct.whatsapp_number ? 'No contact info' : null}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <StatusChip label={ct.role_tag} tone="neutral" />
                            <button
                              onClick={() => setContactModal({ ...ct })}
                              className="p-1 rounded hover:bg-surface-muted text-muted hover:text-ink"
                              title="Edit contact"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteContact(ct.id)}
                              className="p-1 rounded hover:bg-[#FDE8E7] text-muted hover:text-[#B42318]"
                              title="Delete contact"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )
            ) : null}

            {/* Threaded Multi-Rep Emails Tab */}
            {drawerTab === 'emails' ? (
              <div className="space-y-3">
                {/* Filter Bar */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    onClick={() => setRepFilter('ALL')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                      repFilter === 'ALL'
                        ? 'bg-brand-solid text-white'
                        : 'bg-surface-muted text-body hover:bg-border-subtle'
                    }`}
                  >
                    All Reps ({detail.email_count ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/emails?companyId=${detail.company.id}`)}
                    className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-brand-bg text-brand-text hover:opacity-90"
                  >
                    Open Full View
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                  {repTabs.map(([rep, count]) => (
                    <button
                      key={rep}
                      onClick={() => setRepFilter(rep)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        repFilter === rep
                          ? 'bg-brand-solid text-white'
                          : 'bg-surface-muted text-body hover:bg-border-subtle'
                      }`}
                    >
                      {rep} ({count})
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    value={emailSearch}
                    onChange={(e) => setEmailSearch(e.target.value)}
                    placeholder="Search subject or body (e.g. price, quote, 40ft)..."
                    className="flex-1 h-8 rounded-full border border-border px-3 text-xs bg-surface-subtle focus:outline-none focus:border-brand"
                  />
                  <label className="inline-flex items-center gap-1 text-xs font-semibold text-body cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyAttachments}
                      onChange={(e) => setOnlyAttachments(e.target.checked)}
                    />
                    <Paperclip className="w-3.5 h-3.5" />
                    Attachments
                  </label>
                </div>

                {/* Gemini AI Email Summarizer */}
                <EmailAiSummary
                  companyId={detail.company.id}
                  companyName={detail.company.name}
                  totalEmails={detail.email_count ?? 0}
                  compact
                />

                {/* Pinned Key Pricing / Spec Emails */}
                {pinnedEmails.length > 0 ? (
                  <div className="p-2.5 rounded-xl bg-[#FEF3C7]/60 border border-[#D97706]/30 space-y-1.5">
                    <div className="text-[11px] font-extrabold text-[#92400E] flex items-center gap-1">
                      <Pin className="w-3 h-3" />
                      Pinned Key Emails ({pinnedEmails.length})
                    </div>
                    {pinnedEmails.map((pe: any) => (
                      <div key={`pin-${pe.id}`} className="text-xs bg-white rounded-lg p-2 border border-border-subtle">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-ink truncate">{pe.subject}</span>
                          <span className="text-[10px] text-muted shrink-0">
                            {pe.rep_name} · {formatDateTime(pe.sent_at)}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted truncate mt-0.5">{pe.snippet}</div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Grouped Conversation Threads */}
                {emailsLoading ? (
                  <div className="space-y-2.5">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={`sk-em-${i}`} className="p-3 rounded-xl border border-border-subtle space-y-2">
                        <Skeleton className="h-3.5 w-48" />
                        <Skeleton className="h-3 w-full" />
                        <Skeleton className="h-3 w-3/4" />
                      </div>
                    ))}
                  </div>
                ) : threads.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted">
                    No synced emails match these filters.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] text-muted px-0.5">
                      <span>
                        Showing <strong className="text-ink">{loadedEmails.length}</strong> of{' '}
                        <strong className="text-ink">{totalMatchingEmails}</strong> emails (newest first)
                      </span>
                    </div>
                    {threads.map((thr) => {
                      const isOpen = expandedThreads[thr.key] ?? true;
                      const rawThreadKey = String(thr.messages[0]?.thread_key || '');
                      const hasPrivate = thr.messages.some((m: any) => Boolean(m.is_private));
                      const allPrivate = thr.messages.every((m: any) => Boolean(m.is_private));
                      return (
                        <div
                          key={thr.key}
                          className="border border-border-subtle rounded-xl overflow-hidden bg-white"
                        >
                          <div className="w-full px-3 py-2 bg-surface-muted flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedThreads((p) => ({ ...p, [thr.key]: !isOpen }))
                              }
                              className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                            >
                              {isOpen ? (
                                <ChevronDown className="w-4 h-4 text-muted shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                              )}
                              <span className="text-xs font-extrabold text-ink truncate">
                                {thr.subject}
                              </span>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {hasPrivate ? (
                                <StatusChip label="Hidden" tone="warning" />
                              ) : null}
                              {isAdmin && rawThreadKey && selectedId ? (
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    await api.patch('/companies/emails/thread-privacy', {
                                      company_id: selectedId,
                                      thread_key: rawThreadKey,
                                      is_private: !allPrivate,
                                    });
                                    qc.invalidateQueries({
                                      queryKey: ['company-detail', selectedId],
                                    });
                                    qc.invalidateQueries({
                                      queryKey: ['company-emails', selectedId],
                                    });
                                    qc.invalidateQueries({ queryKey: ['customer-emails'] });
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-border bg-white text-[10px] font-bold text-body hover:text-ink"
                                  title={
                                    allPrivate
                                      ? 'Unhide entire thread for team'
                                      : 'Hide entire thread from reps'
                                  }
                                >
                                  {allPrivate ? (
                                    <Eye className="w-3 h-3" />
                                  ) : (
                                    <EyeOff className="w-3 h-3" />
                                  )}
                                  {allPrivate ? 'Unhide' : 'Hide'}
                                </button>
                              ) : null}
                              {thr.reps.map((r) => (
                                <StatusChip key={r} label={r} tone="brand" />
                              ))}
                              {thr.hasAtt ? <Paperclip className="w-3.5 h-3.5 text-muted" /> : null}
                              <StatusChip label={`${thr.messages.length}`} tone="neutral" />
                            </div>
                          </div>

                          {isOpen ? (
                            <div className="p-2.5 space-y-2 bg-surface-subtle/40">
                              {thr.messages.map((m: any, idx: number) => {
                                const isNewest = idx === 0;
                                const msgOpen = expandedMessages[m.id] ?? isNewest;
                                return (
                                  <EmailMessageCard
                                    key={m.id}
                                    compact
                                    message={m}
                                    expanded={msgOpen}
                                    onToggleExpand={() =>
                                      setExpandedMessages((p) => ({ ...p, [m.id]: !msgOpen }))
                                    }
                                    onTogglePin={async () => {
                                      await api.patch(`/companies/emails/${m.id}/pin`);
                                      qc.invalidateQueries({
                                        queryKey: ['company-detail', selectedId],
                                      });
                                      qc.invalidateQueries({
                                        queryKey: ['company-emails', selectedId],
                                      });
                                    }}
                                    canTogglePrivacy={isAdmin}
                                    onTogglePrivacy={async () => {
                                      await api.patch(`/companies/emails/${m.id}/privacy`, {
                                        is_private: !m.is_private,
                                      });
                                      qc.invalidateQueries({
                                        queryKey: ['company-detail', selectedId],
                                      });
                                      qc.invalidateQueries({
                                        queryKey: ['company-emails', selectedId],
                                      });
                                      qc.invalidateQueries({ queryKey: ['customer-emails'] });
                                    }}
                                  />
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}

                    <div ref={emailSentinelRef} className="py-2 flex justify-center">
                      {fetchingMoreEmails ? (
                        <div className="w-full space-y-2">
                          <Skeleton className="h-14 w-full rounded-xl" />
                        </div>
                      ) : hasMoreEmails ? (
                        <Button
                          variant="outlined"
                          size="sm"
                          onClick={() => void fetchMoreEmails()}
                        >
                          Load 20 more ({Math.max(0, totalMatchingEmails - loadedEmails.length)} remaining)
                        </Button>
                      ) : loadedEmails.length > 20 ? (
                        <span className="text-[11px] text-muted">All {totalMatchingEmails} emails loaded</span>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {drawerTab === 'opportunities' ? (
              <div className="space-y-2">
                {(detail.opportunities || []).map((op: any) => (
                  <div
                    key={op.id}
                    onClick={() => navigate(`/opportunities?open=${op.id}`)}
                    className="p-2.5 rounded-xl border border-border-subtle flex items-center justify-between gap-2 cursor-pointer hover:border-brand/60 hover:bg-surface-subtle transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink truncate">{op.title}</div>
                      <div className="text-[11px] text-muted">
                        Stage: <strong>{op.stage_name}</strong> · Win {op.win_probability}% · Close{' '}
                        {formatDate(op.expected_close_date)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-xs font-extrabold text-ink">
                        {op.currency} {Number(op.amount).toLocaleString()}
                      </div>
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-brand-text">
                        Open Deal
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {drawerTab === 'erp' ? (
              <div className="space-y-3 text-xs">
                {!erpSamples?.linked ? (
                  <div className="p-4 rounded-xl bg-surface-subtle border border-border-subtle text-center space-y-2">
                    <Package className="w-6 h-6 text-muted mx-auto" />
                    <div className="font-bold text-ink">Not linked to ERP yet</div>
                    <p className="text-muted">
                      Promote this prospect to a Sample Customer or Current Customer to track ERP
                      sample dispatches and credit details here.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-surface-subtle border border-border-subtle">
                      <div>
                        <div className="text-muted font-semibold">ERP Customer ID</div>
                        <div className="font-bold text-ink">{erpSamples.erpCustomerId}</div>
                      </div>
                      <div>
                        <div className="text-muted font-semibold">ERP Code</div>
                        <div className="font-bold text-ink">
                          {erpSamples.customer?.cscode || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted font-semibold">Credit Limit</div>
                        <div className="font-bold text-ink">
                          {erpSamples.customer?.creditlimit ?? '—'}
                        </div>
                      </div>
                    </div>

                    <div>
                      <h4 className="font-extrabold uppercase tracking-wider text-muted mb-2">
                        ERP Sample Requests ({erpSamples.samples?.length || 0})
                      </h4>
                      {erpSamples.samples?.length === 0 ? (
                        <div className="p-4 rounded-xl border border-border-subtle text-center text-muted">
                          No sample requests found in ERP for this customer.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {(erpSamples.samples || []).map((s: any) => (
                            <div
                              key={s.id}
                              className="p-2.5 rounded-xl border border-border-subtle flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-ink">
                                  Sample #{s.ordernum || s.id}
                                </div>
                                <div className="text-[11px] text-muted">
                                  Date: {formatDate(s.date)} · Required: {formatDate(s.requiredDate)}
                                  {s.dispdate ? ` · Dispatched: ${formatDate(s.dispdate)}` : ''}
                                  {s.dispnum ? ` (${s.dispby || ''} ${s.dispnum})` : ''}
                                </div>
                              </div>
                              <StatusChip label={s.status || 'PENDING'} tone="info" />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : null}

            {drawerTab === 'activity' ? (
              <div className="space-y-2.5">
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Log a call, meeting note, or update..."
                    className="flex-1 h-8 rounded-full border border-border px-3 text-xs focus:outline-none focus:border-brand"
                  />
                  <Button type="submit" variant="tonal" size="sm">
                    Add Note
                  </Button>
                </form>
                <div className="space-y-1.5">
                  {(detail.activities || []).map((a: any) => (
                    <div key={a.id} className="p-2.5 rounded-xl bg-surface-subtle text-xs">
                      <div className="flex items-center justify-between font-bold text-ink">
                        <span>{a.subject || a.activity_type}</span>
                        <span className="text-[10px] font-normal text-muted">
                          {a.created_by_name} · {formatDateTime(a.created_at)}
                        </span>
                      </div>
                      {a.body ? <p className="text-muted mt-0.5">{a.body}</p> : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : detailLoading ? (
          <div className="space-y-4 py-2">
            <div className="flex gap-2 pb-2 border-b border-border-subtle">
              <Skeleton className="h-7 w-28 rounded-full" />
              <Skeleton className="h-7 w-20 rounded-full" />
              <Skeleton className="h-7 w-24 rounded-full" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-surface-subtle border border-border-subtle">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={`sk-det-${i}`} className="space-y-1.5">
                  <Skeleton className="h-2.5 w-16" />
                  <Skeleton className="h-3.5 w-24" />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={`sk-ct-${i}`} className="h-12 w-full rounded-xl" />
              ))}
            </div>
          </div>
        ) : null}
      </SlideOverDrawer>

      {/* Import Country Excel Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Companies & Contacts (.xlsx)"
        subtitle="Download the sample Excel template, fill in your companies and contact persons, and upload it here."
        maxWidth="sm"
        footer={
          <div className="w-full flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="tonal"
              size="sm"
              onClick={async () => {
                const res = await api.get('/companies/import-template', { responseType: 'blob' });
                const url = URL.createObjectURL(res.data);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Earthfoam_CRM_Import_Template.xlsx';
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              <Download className="w-3.5 h-3.5" />
              Sample Excel
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="outlined" onClick={() => setImportOpen(false)}>
                Close
              </Button>
              <Button
                variant="primary"
                disabled={!importFile}
                loading={saving}
                onClick={async () => {
                  if (!importFile) return;
                  setSaving(true);
                  try {
                    const fd = new FormData();
                    fd.append('file', importFile);
                    if (division) fd.append('erp_company_id', String(division));
                    const res = await api.post('/companies/import-excel', fd);
                    setImportResult(res.data);
                    qc.invalidateQueries({ queryKey: ['companies'] });
                    qc.invalidateQueries({ queryKey: ['contacts'] });
                    qc.invalidateQueries({ queryKey: ['opportunities'] });
                    qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Upload &amp; Import
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => setImportFile(e.target.files?.[0] || null)}
            className="w-full text-xs"
          />
          {importResult ? (
            <div className="p-3 rounded-xl bg-[#DCFCE7] text-[#166534] font-semibold space-y-1">
              <div>Import Complete:</div>
              <div>
                • New Companies: {importResult.imported} · Enriched Existing: {importResult.enriched}
              </div>
              <div>• Contacts Added: {importResult.contactsAdded}</div>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Merge Duplicate Company Modal */}
      <Modal
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        title={`Merge "${detail?.company?.name || ''}" Into Another Company`}
        subtitle="Moves all contacts, emails, opportunities, and activities to the target company and soft-deletes this duplicate."
        maxWidth="sm"
        footer={
          <>
            <Button variant="outlined" onClick={() => setMergeOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!mergeTargetId}
              loading={saving}
              onClick={async () => {
                if (!selectedId || !mergeTargetId) return;
                setSaving(true);
                try {
                  await api.post('/companies/merge', {
                    sourceId: selectedId,
                    targetId: Number(mergeTargetId),
                  });
                  setMergeOpen(false);
                  setSelectedId(Number(mergeTargetId));
                  qc.invalidateQueries({ queryKey: ['companies'] });
                } finally {
                  setSaving(false);
                }
              }}
            >
              Confirm Merge
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <label className="font-bold text-ink block">Target Company (keep this one) *</label>
          <SearchSelect
            value={mergeTargetId}
            onChange={setMergeTargetId}
            options={companies
              .filter((c: any) => Number(c.id) !== Number(selectedId))
              .map((c: any) => ({
                value: String(c.id),
                label: c.name,
                sublabel: `${c.country || ''} · ${c.customer_type}`,
              }))}
            placeholder="Search target company..."
          />
        </div>
      </Modal>

      {/* Promote to ERP Modal */}
      <Modal
        open={promoteOpen}
        onClose={() => setPromoteOpen(false)}
        title="Promote Prospect in ERP"
        subtitle="Creates or upgrades the linked custsup record via signed ERP Bridge API."
        maxWidth="sm"
      >
        <div className="space-y-3 text-xs">
          <p className="text-muted">
            Choose target ERP customer status for <strong>{detail?.company?.name}</strong>:
          </p>
          <div className="flex flex-col gap-2">
            {detail?.company?.customer_type === 'POTENTIAL' ? (
              <Button
                variant="tonal"
                onClick={async () => {
                  await api.post(`/companies/${selectedId}/promote`, { target_type: 'SAMPLE' });
                  setPromoteOpen(false);
                  qc.invalidateQueries({ queryKey: ['company-detail', selectedId] });
                  qc.invalidateQueries({ queryKey: ['companies'] });
                }}
              >
                Promote to Sample Customer (Step 1)
              </Button>
            ) : null}
            <Button
              variant="primary"
              onClick={async () => {
                await api.post(`/companies/${selectedId}/promote`, { target_type: 'CURRENT' });
                setPromoteOpen(false);
                qc.invalidateQueries({ queryKey: ['company-detail', selectedId] });
                qc.invalidateQueries({ queryKey: ['companies'] });
              }}
            >
              Promote to Current Customer (ERP custsup)
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add/Edit Contact Modal */}
      <Modal
        open={Boolean(contactModal)}
        onClose={() => setContactModal(null)}
        title={contactModal?.id ? 'Edit Contact' : 'Add Contact'}
        footer={
          <>
            <Button variant="outlined" onClick={() => setContactModal(null)}>
              Cancel
            </Button>
            <Button type="submit" form="company-contact-form" variant="primary" loading={saving}>
              Save Contact
            </Button>
          </>
        }
      >
        {contactModal ? (
          <form id="company-contact-form" onSubmit={handleSaveContact} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-ink block mb-1">Full Name *</label>
                <input
                  required
                  value={contactModal.full_name || ''}
                  onChange={(e) => setContactModal({ ...contactModal, full_name: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Title</label>
                <input
                  value={contactModal.title || ''}
                  onChange={(e) => setContactModal({ ...contactModal, title: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Email</label>
                <input
                  type="email"
                  value={contactModal.email || ''}
                  onChange={(e) => setContactModal({ ...contactModal, email: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Phone</label>
                <input
                  value={contactModal.phone || ''}
                  onChange={(e) => setContactModal({ ...contactModal, phone: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">WhatsApp Number</label>
                <input
                  value={contactModal.whatsapp_number || ''}
                  onChange={(e) =>
                    setContactModal({ ...contactModal, whatsapp_number: e.target.value })
                  }
                  placeholder="+94 77..."
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">LinkedIn URL</label>
                <input
                  value={contactModal.linkedin || ''}
                  onChange={(e) => setContactModal({ ...contactModal, linkedin: e.target.value })}
                  placeholder="https://linkedin.com/in/..."
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Role</label>
                <select
                  value={contactModal.role_tag || 'OTHER'}
                  onChange={(e) => setContactModal({ ...contactModal, role_tag: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                >
                  <option value="PRIMARY">Primary</option>
                  <option value="FINANCE">Finance</option>
                  <option value="MARKETING">Marketing</option>
                  <option value="LOGISTICS">Logistics</option>
                  <option value="PURCHASING">Purchasing</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-1.5 font-semibold text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(contactModal.do_not_email)}
                    onChange={(e) =>
                      setContactModal({ ...contactModal, do_not_email: e.target.checked ? 1 : 0 })
                    }
                  />
                  Do Not Email (Unsubscribed)
                </label>
              </div>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* New Prospect Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Prospect / Company"
        subtitle="Add a prospect or customer. Create opportunities anytime from the Opportunities pipeline."
        footer={
          <>
            <Button variant="outlined" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-company-form" variant="primary" loading={saving}>
              Create
            </Button>
          </>
        }
      >
        <form id="new-company-form" onSubmit={handleCreate} className="space-y-3 text-xs">
          {formError ? (
            <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] font-semibold">
              {formError}
            </div>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="sm:col-span-2 flex items-center justify-between gap-2 pb-1">
              <span className="font-bold text-ink">Account Type</span>
              <div className="inline-flex rounded-lg bg-surface-subtle p-0.5 border border-border-subtle">
                {(['BUSINESS', 'INDIVIDUAL'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setForm({ ...form, account_kind: k })}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                      form.account_kind === k
                        ? 'bg-white text-ink shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {k === 'BUSINESS' ? 'Business / Company' : 'Individual (Person)'}
                  </button>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="font-bold text-ink block mb-1">
                {form.account_kind === 'INDIVIDUAL' ? 'Full Name *' : 'Company Name *'}
              </label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
              {dupMatches.length > 0 ? (
                <div className="mt-1.5 p-2.5 rounded-lg bg-[#FFFBEB] border border-[#F59E0B] text-[#92400E] space-y-1.5">
                  <div className="font-bold flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Similar companies found ({dupMatches.length})
                    </span>
                    <span className="text-[10px] font-normal opacity-80">
                      Reference only — you can still add if distinct
                    </span>
                  </div>
                  <div className="space-y-1">
                    {dupMatches.map((m, idx) => (
                      <div
                        key={m.id ?? `restricted-${idx}`}
                        className="flex items-center justify-between gap-2 bg-white/70 rounded px-2 py-1"
                      >
                        <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                          <StatusChip
                            label={`${m.similarity}% match`}
                            tone={
                              m.similarity >= 85
                                ? 'danger'
                                : m.similarity >= 75
                                  ? 'warning'
                                  : 'neutral'
                            }
                          />
                          <strong className="text-ink">{m.name}</strong>
                          {!m.restricted ? (
                            <span className="text-[11px] opacity-85">
                              {[m.country, m.customer_type, m.email_domains]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          ) : null}
                        </div>
                        {!m.restricted && m.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCreateOpen(false);
                              setSelectedId(m.id);
                              setDrawerTab('overview');
                            }}
                            className="underline font-bold shrink-0 text-[11px]"
                          >
                            Open Existing
                          </button>
                        ) : (
                          <span className="text-[10px] text-muted shrink-0">Another team</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Customer Type</label>
              <select
                value={form.customer_type}
                onChange={(e) => setForm({ ...form, customer_type: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2 bg-white"
              >
                <option value="POTENTIAL">Potential Customer</option>
                <option value="SAMPLE">Sample Customer</option>
                <option value="CURRENT">Current Customer</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Country</label>
              <SearchSelect
                value={form.country}
                onChange={(val) => setForm({ ...form, country: val })}
                options={countryOptions}
                placeholder="Select country..."
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">
                {isLocalOnly || Number(form.erp_company_id) === 7 ? 'City (Sri Lanka)' : 'City'}
              </label>
              {isLocalOnly || Number(form.erp_company_id) === 7 ? (
                <SearchSelect
                  value={form.city}
                  onChange={(val) => setForm({ ...form, city: val })}
                  options={slCityOptions}
                  placeholder="Search Sri Lanka city..."
                />
              ) : (
                <input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="e.g. Toronto, New York"
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="font-bold text-ink block mb-1">Address</label>
              <input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Street address..."
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Category</label>
              <input
                value={form.customer_category}
                onChange={(e) => setForm({ ...form, customer_category: e.target.value })}
                placeholder="e.g. Hotel, Villa, Mattress Brand"
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Brand Name</label>
              <input
                value={form.brand_name}
                onChange={(e) => setForm({ ...form, brand_name: e.target.value })}
                placeholder="Optional brand / chain"
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            {form.account_kind === 'BUSINESS' ? (
              <div>
                <label className="font-bold text-ink block mb-1">Website</label>
                <input
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://..."
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
            ) : null}
            <div>
              <label className="font-bold text-ink block mb-1">LinkedIn</label>
              <input
                value={form.linkedin}
                onChange={(e) => setForm({ ...form, linkedin: e.target.value })}
                placeholder="https://linkedin.com/..."
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Visibility</label>
              <select
                value={form.visibility}
                onChange={(e) => setForm({ ...form, visibility: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2 bg-white"
              >
                <option value="ALL">Everyone</option>
                <option value="TEAM">Teams &amp; People</option>
                <option value="PRIVATE">Private (Assigned Only)</option>
              </select>
            </div>
            {user?.role === 'SUPER_ADMIN' ? (
              <div>
                <label className="font-bold text-ink block mb-1">Division</label>
                <select
                  value={form.erp_company_id}
                  onChange={(e) => setForm({ ...form, erp_company_id: Number(e.target.value) })}
                  className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                >
                  <option value={3}>Earthfoam (Export)</option>
                  <option value={7}>Earthfoam (Retail)</option>
                </select>
              </div>
            ) : null}
            {form.visibility === 'TEAM' ? (
              <>
                <div className="sm:col-span-2">
                  <label className="font-bold text-ink block mb-1">
                    Teams (pick 1 or more)
                  </label>
                  <MultiSearchSelect
                    values={form.shared_team_ids}
                    onChange={(vals) => setForm({ ...form, shared_team_ids: vals })}
                    options={teamOptions}
                    placeholder="Select teams..."
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-bold text-ink block mb-1">
                    People (pick 1 or more)
                  </label>
                  <MultiSearchSelect
                    values={form.shared_user_ids}
                    onChange={(vals) => setForm({ ...form, shared_user_ids: vals })}
                    options={userOptions}
                    placeholder="Search and select people..."
                  />
                </div>
              </>
            ) : null}
            <div className="sm:col-span-2 pt-2 border-t border-border-subtle space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-bold text-ink">
                  Contact Persons (Email or Phone required per contact)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      contacts: [
                        ...form.contacts,
                        {
                          full_name: '',
                          title: '',
                          role_tag: 'OTHER',
                          email: '',
                          phone: '',
                          whatsapp_number: '',
                          linkedin: '',
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-text hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  Add Contact
                </button>
              </div>
              {form.contacts.map((c, idx) => (
                <div
                  key={idx}
                  className="p-2 rounded-xl bg-surface-subtle border border-border-subtle space-y-1.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <input
                      value={c.full_name}
                      onChange={(e) => {
                        const next = [...form.contacts];
                        next[idx] = { ...c, full_name: e.target.value };
                        setForm({ ...form, contacts: next });
                      }}
                      placeholder="Contact Name"
                      className="h-7 rounded-lg border border-border bg-white px-2"
                    />
                    <input
                      value={c.title}
                      onChange={(e) => {
                        const next = [...form.contacts];
                        next[idx] = { ...c, title: e.target.value };
                        setForm({ ...form, contacts: next });
                      }}
                      placeholder="Title (e.g. Buyer)"
                      className="h-7 rounded-lg border border-border bg-white px-2"
                    />
                    <select
                      value={c.role_tag}
                      onChange={(e) => {
                        const next = [...form.contacts];
                        next[idx] = { ...c, role_tag: e.target.value };
                        setForm({ ...form, contacts: next });
                      }}
                      className="h-7 rounded-lg border border-border bg-white px-2"
                    >
                      <option value="PRIMARY">Primary</option>
                      <option value="PURCHASING">Purchasing</option>
                      <option value="FINANCE">Finance</option>
                      <option value="LOGISTICS">Logistics</option>
                      <option value="MARKETING">Marketing</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="email"
                      value={c.email}
                      onChange={(e) => {
                        const next = [...form.contacts];
                        next[idx] = { ...c, email: e.target.value };
                        setForm({ ...form, contacts: next });
                      }}
                      placeholder="Email *"
                      className="flex-1 h-7 rounded-lg border border-border bg-white px-2"
                    />
                    <input
                      value={c.phone}
                      onChange={(e) => {
                        const next = [...form.contacts];
                        next[idx] = { ...c, phone: e.target.value };
                        setForm({ ...form, contacts: next });
                      }}
                      placeholder="Phone *"
                      className="flex-1 h-7 rounded-lg border border-border bg-white px-2"
                    />
                    {form.contacts.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            contacts: form.contacts.filter((_, i) => i !== idx),
                          })
                        }
                        className="p-1 text-muted hover:text-[#B42318]"
                        title="Remove contact"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <input
                      value={c.whatsapp_number}
                      onChange={(e) => {
                        const next = [...form.contacts];
                        next[idx] = { ...c, whatsapp_number: e.target.value };
                        setForm({ ...form, contacts: next });
                      }}
                      placeholder="WhatsApp (optional)"
                      className="h-7 rounded-lg border border-border bg-white px-2"
                    />
                    <input
                      value={c.linkedin}
                      onChange={(e) => {
                        const next = [...form.contacts];
                        next[idx] = { ...c, linkedin: e.target.value };
                        setForm({ ...form, contacts: next });
                      }}
                      placeholder="LinkedIn URL (optional)"
                      className="h-7 rounded-lg border border-border bg-white px-2"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
