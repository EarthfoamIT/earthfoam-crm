import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ColumnDef, ColumnFiltersState } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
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
import {
  Button,
  DataTable,
  Modal,
  MultiSearchSelect,
  SearchSelect,
  SlideOverDrawer,
  StatusChip,
  customerTypeTone,
} from '@/components/ui';
import type { HeaderFilterValue } from '@/components/ui/DataTable';
import { formatDate, formatDateTime } from '@/lib/date';

type DrawerTab = 'overview' | 'emails' | 'opportunities' | 'erp' | 'activity';

export const CompaniesPage: React.FC = () => {
  const { division, user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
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

  const [selectedId, setSelectedId] = useState<number | null>(
    searchParams.get('open') ? Number(searchParams.get('open')) : null,
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('overview');
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState<any>({});

  // Email tab filters
  const [repFilter, setRepFilter] = useState<string>('ALL');
  const [emailSearch, setEmailSearch] = useState('');
  const [onlyAttachments, setOnlyAttachments] = useState(false);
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
    customer_type: 'POTENTIAL',
    country: 'Canada',
    city: '',
    website: '',
    email_domains: '',
    visibility: 'TEAM',
    shared_team_ids: [] as string[],
    shared_user_ids: [] as string[],
    erp_company_id: division || 3,
    initial_amount: '15000',
    contacts: [{ full_name: '', title: '', role_tag: 'PRIMARY', email: '', phone: '' }],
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
    if (c !== null) setPickValue('country', c);
    if (r !== null) setPickValue('region', r);
  }, [searchParams]);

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

  const { data: companies = [], isLoading } = useQuery({
    queryKey: ['companies', division, search],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (division) params.set('division', String(division));
      if (search.trim()) params.set('search', search.trim());
      return (await api.get(`/companies?${params.toString()}`)).data;
    },
  });

  const { data: detail } = useQuery({
    queryKey: ['company-detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => (await api.get(`/companies/${selectedId}`)).data,
  });

  const { data: erpSamples } = useQuery({
    queryKey: ['company-erp-samples', selectedId],
    enabled: Boolean(selectedId && drawerTab === 'erp'),
    queryFn: async () => (await api.get(`/companies/${selectedId}/erp-samples`)).data,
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
    if (!onlyMine || !user?.id) return companies;
    const uid = Number(user.id);
    return companies.filter(
      (c: any) => Number(c.sales_person_id) === uid || Number(c.account_holder_id) === uid,
    );
  }, [companies, onlyMine, user?.id]);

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

  // Group emails by thread_key with rep filter & search
  const { repTabs, pinnedEmails, threads } = useMemo(() => {
    const all = detail?.emails || [];
    const repMap = new Map<string, number>();
    for (const e of all) {
      const label = e.rep_name || e.from_email || 'Unknown';
      repMap.set(label, (repMap.get(label) || 0) + 1);
    }

    const q = emailSearch.trim().toLowerCase();
    const filtered = all.filter((e: any) => {
      const label = e.rep_name || e.from_email || 'Unknown';
      if (repFilter !== 'ALL' && label !== repFilter) return false;
      if (onlyAttachments && !e.has_attachments) return false;
      if (q) {
        const hay = `${e.subject || ''} ${e.body_text || ''} ${e.from_email || ''} ${e.to_emails || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const pinned = filtered.filter((e: any) => e.is_pinned);

    const byThread = new Map<string, any[]>();
    for (const e of filtered) {
      const key = e.thread_key || `single-${e.id}`;
      if (!byThread.has(key)) byThread.set(key, []);
      byThread.get(key)!.push(e);
    }

    const threadList = Array.from(byThread.entries()).map(([key, msgs]) => {
      const sortedAsc = [...msgs].sort(
        (a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime(),
      );
      const latest = sortedAsc[sortedAsc.length - 1];
      const reps = Array.from(new Set(sortedAsc.map((m) => m.rep_name).filter(Boolean)));
      const hasAtt = sortedAsc.some((m) => m.has_attachments);
      return {
        key,
        subject: latest.subject || '(no subject)',
        latest,
        messages: sortedAsc,
        reps,
        hasAtt,
      };
    });

    threadList.sort(
      (a, b) => new Date(b.latest.sent_at).getTime() - new Date(a.latest.sent_at).getTime(),
    );

    return {
      repTabs: Array.from(repMap.entries()),
      pinnedEmails: pinned,
      threads: threadList,
    };
  }, [detail?.emails, repFilter, emailSearch, onlyAttachments]);

  const columns = useMemo<ColumnDef<any, any>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Company Name',
        cell: ({ row }) => (
          <div>
            <div className="font-bold text-ink">{row.original.name}</div>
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
      if (!c.email.trim() && !c.phone.trim()) {
        setFormError(`Contact "${c.full_name}" requires either an email or a phone number.`);
        return;
      }
    }
    setSaving(true);
    try {
      await api.post('/companies', {
        name: form.name,
        customer_type: form.customer_type,
        country: form.country,
        city: form.city,
        website: form.website,
        email_domains: form.email_domains,
        visibility: form.visibility,
        shared_team_ids: form.shared_team_ids.map(Number),
        shared_user_ids: form.shared_user_ids.map(Number),
        erp_company_id: Number(form.erp_company_id),
        initial_amount: Number(form.initial_amount || 0),
        contacts: filledContacts,
      });
      setCreateOpen(false);
      setDupMatches([]);
      setForm((prev) => ({
        ...prev,
        name: '',
        city: '',
        website: '',
        email_domains: '',
        contacts: [{ full_name: '', title: '', role_tag: 'PRIMARY', email: '', phone: '' }],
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
        customer_type: editForm.customer_type,
        country: editForm.country,
        region: editForm.region,
        city: editForm.city,
        website: editForm.website,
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
          <Button variant="outlined" size="sm" onClick={handleExportList}>
            <Download className="w-3.5 h-3.5" />
            Export Email List
          </Button>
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
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            New Prospect / Company
          </Button>
        </div>
      </div>

      <DataTable
        screenKey="companies"
        data={displayedCompanies}
        columns={columns}
        loading={isLoading}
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
              placeholder="Search company, person, city..."
              className="h-7 rounded-full border border-border px-3 text-xs bg-surface-subtle focus:outline-none focus:border-brand w-52"
            />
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
            <div className="flex items-center gap-1.5">
              <StatusChip
                label={detail.company.customer_type}
                tone={customerTypeTone(detail.company.customer_type)}
              />
              {detail.company.customer_type !== 'CURRENT' ? (
                <Button variant="tonal" size="sm" onClick={() => setPromoteOpen(true)}>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Promote
                </Button>
              ) : null}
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
              <Button variant="outlined" size="sm" onClick={() => setEditMode((v) => !v)}>
                <Edit3 className="w-3.5 h-3.5" />
                {editMode ? 'Cancel' : 'Edit'}
              </Button>
            </div>
          ) : null
        }
      >
        {detail?.company ? (
          <div className="space-y-4">
            {/* Drawer Tabs */}
            <div className="flex items-center gap-1 border-b border-border-subtle pb-2 overflow-x-auto">
              {[
                { id: 'overview', label: `Overview & Contacts (${detail.contacts?.length || 0})` },
                { id: 'emails', label: `Emails (${detail.emails?.length || 0})` },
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
                      <label className="font-bold text-ink block mb-1">Company Name</label>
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
                      <input
                        value={editForm.city || ''}
                        onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                        className="w-full h-8 rounded-lg border border-border px-2.5"
                      />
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
                    <Button type="button" variant="danger" size="sm" onClick={handleSoftDeleteCompany}>
                      <Trash2 className="w-3.5 h-3.5" />
                      Soft Delete
                    </Button>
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
                        {detail.company.website || '—'}
                      </div>
                    </div>
                  </div>

                  {/* Contacts CRUD */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-muted">
                        Contacts ({detail.contacts?.length || 0})
                      </h4>
                      <Button
                        variant="tonal"
                        size="sm"
                        onClick={() =>
                          setContactModal({
                            full_name: '',
                            title: '',
                            email: '',
                            phone: '',
                            role_tag: 'PRIMARY',
                            do_not_email: 0,
                          })
                        }
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Add Contact
                      </Button>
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
                            <div className="text-[11px] text-muted truncate">
                              {[ct.email, ct.phone].filter(Boolean).join(' · ') || 'No contact info'}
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
                    All Reps ({detail.emails?.length || 0})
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
                {threads.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted">
                    No synced emails match these filters.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {threads.map((thr) => {
                      const isOpen = expandedThreads[thr.key] ?? true;
                      return (
                        <div
                          key={thr.key}
                          className="border border-border-subtle rounded-xl overflow-hidden bg-white"
                        >
                          <button
                            onClick={() =>
                              setExpandedThreads((p) => ({ ...p, [thr.key]: !isOpen }))
                            }
                            className="w-full px-3 py-2 bg-surface-muted flex items-center justify-between gap-2 text-left"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isOpen ? (
                                <ChevronDown className="w-4 h-4 text-muted shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                              )}
                              <span className="text-xs font-extrabold text-ink truncate">
                                {thr.subject}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {thr.reps.map((r) => (
                                <StatusChip key={r} label={r} tone="brand" />
                              ))}
                              {thr.hasAtt ? <Paperclip className="w-3.5 h-3.5 text-muted" /> : null}
                              <StatusChip label={`${thr.messages.length}`} tone="neutral" />
                            </div>
                          </button>

                          {isOpen ? (
                            <div className="divide-y divide-border-subtle">
                              {thr.messages.map((m: any, idx: number) => {
                                const isLast = idx === thr.messages.length - 1;
                                const msgOpen = expandedMessages[m.id] ?? isLast;
                                const isInbound = m.direction === 'INBOUND';
                                return (
                                  <div
                                    key={m.id}
                                    className={`p-2.5 border-l-4 ${
                                      isInbound ? 'border-l-[#0284C7] bg-[#E0F2FE]/15' : 'border-l-brand'
                                    }`}
                                  >
                                    <div
                                      onClick={() =>
                                        setExpandedMessages((p) => ({ ...p, [m.id]: !msgOpen }))
                                      }
                                      className="flex items-center justify-between gap-2 cursor-pointer"
                                    >
                                      <div className="text-xs min-w-0">
                                        <span className="font-bold text-ink">
                                          {isInbound
                                            ? m.contact_name || m.from_email
                                            : `${m.rep_name || m.from_email} (Earthfoam)`}
                                        </span>
                                        <span className="text-muted"> → {m.to_emails}</span>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="text-[10px] text-muted">{formatDateTime(m.sent_at)}</span>
                                        <button
                                          onClick={async (e) => {
                                            e.stopPropagation();
                                            await api.patch(`/companies/emails/${m.id}/pin`);
                                            qc.invalidateQueries({
                                              queryKey: ['company-detail', selectedId],
                                            });
                                          }}
                                          className={`p-1 rounded hover:bg-surface-muted ${
                                            m.is_pinned ? 'text-[#D97706]' : 'text-muted'
                                          }`}
                                          title={m.is_pinned ? 'Unpin' : 'Pin key email'}
                                        >
                                          <Pin className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>

                                    {msgOpen ? (
                                      <div className="mt-2 space-y-2">
                                        {m.cc_emails ? (
                                          <div className="text-[10px] text-muted">
                                            CC: {m.cc_emails}
                                          </div>
                                        ) : null}
                                        <pre className="whitespace-pre-wrap font-sans text-xs text-body leading-relaxed">
                                          {m.body_text || m.snippet}
                                        </pre>
                                        {m.attachments?.length > 0 ? (
                                          <div className="flex flex-wrap gap-1.5 pt-1">
                                            {m.attachments.map((att: any) => (
                                              <button
                                                key={att.id}
                                                type="button"
                                                onClick={async (e) => {
                                                  e.stopPropagation();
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
                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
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
                                    ) : (
                                      <div className="text-[11px] text-muted truncate mt-0.5">
                                        {m.snippet}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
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
            <div className="sm:col-span-2">
              <label className="font-bold text-ink block mb-1">Company Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
              {dupMatches.length > 0 ? (
                <div className="mt-1.5 p-2 rounded-lg bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] space-y-1">
                  <div className="font-bold flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Possible duplicate company found:
                  </div>
                  {dupMatches.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2">
                      <span>
                        <strong>{m.name}</strong> ({m.similarity}% match
                        {m.country ? ` · ${m.country}` : ''} · {m.customer_type})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCreateOpen(false);
                          setSelectedId(m.id);
                          setDrawerTab('overview');
                        }}
                        className="underline font-bold shrink-0"
                      >
                        Open Existing
                      </button>
                    </div>
                  ))}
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
                        { full_name: '', title: '', role_tag: 'OTHER', email: '', phone: '' },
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
                </div>
              ))}
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
