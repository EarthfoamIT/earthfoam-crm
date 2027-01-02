import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ColumnDef, ColumnFiltersState } from '@tanstack/react-table';
import { AlertTriangle, ArrowUpRight, Plus, Trash2, UserCheck, UserPlus } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import { Button, DataTable, Modal, SearchSelect, StatusChip, customerTypeTone } from '@/components/ui';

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
import type { HeaderFilterValue } from '@/components/ui/DataTable';
import { formatDate } from '@/lib/date';

export const PeoplePage: React.FC = () => {
  const { division, user } = useAuth();
  const canEditPeople = canAccess(user, 'people', 'EDIT');
  const canFullPeople = canAccess(user, 'people', 'FULL');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);

  const getPickValue = (colId: string): string => {
    const entry = columnFilters.find((f) => f.id === colId);
    const sel = (entry?.value as HeaderFilterValue | undefined)?.selected;
    return sel && sel.length === 1 ? sel[0] : '';
  };

  const setPickValue = (colId: string, val: string) => {
    setColumnFilters((prev) => {
      const rest = prev.filter((f) => f.id !== colId);
      return val ? [...rest, { id: colId, value: { selected: [val] } as HeaderFilterValue }] : rest;
    });
  };

  const regionFilter = getPickValue('effective_region');
  const setRegionFilter = (val: string) => {
    setColumnFilters((prev) => {
      const currentCountryEntry = prev.find((f) => f.id === 'effective_country');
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
        (f) => f.id !== 'effective_region' && (keepCountry || f.id !== 'effective_country'),
      );
      return val
        ? [...rest, { id: 'effective_region', value: { selected: [val] } as HeaderFilterValue }]
        : rest;
    });
  };
  const countryFilter = getPickValue('effective_country');
  const setCountryFilter = (val: string) => setPickValue('effective_country', val);
  const salesPersonFilter = getPickValue('sales_person_name');
  const setSalesPersonFilter = (val: string) => setPickValue('sales_person_name', val);
  const accountHolderFilter = getPickValue('account_holder_name');
  const setAccountHolderFilter = (val: string) => setPickValue('account_holder_name', val);
  const [addMode, setAddMode] = useState<null | 'quick' | 'full'>(null);
  const [editingContact, setEditingContact] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    company_id: '',
    full_name: '',
    title: '',
    role_tag: 'PRIMARY',
    email: '',
    phone: '',
    whatsapp_number: '',
    linkedin: '',
    country: 'Canada',
    lead_source: 'Exhibition',
    notes: '',
  });
  const [dupContacts, setDupContacts] = useState<any[]>([]);

  useEffect(() => {
    const nameTrim = form.full_name.trim();
    const emailTrim = form.email.trim();
    if (!addMode || (nameTrim.length < 3 && emailTrim.length < 4)) {
      setDupContacts([]);
      return;
    }
    const timer = setTimeout(() => {
      const p = new URLSearchParams();
      if (nameTrim) p.set('name', nameTrim);
      if (emailTrim) p.set('email', emailTrim);
      if (division) p.set('division', String(division));
      api
        .get(`/contacts/check-duplicate?${p.toString()}`)
        .then((res) => setDupContacts(res.data || []))
        .catch(() => setDupContacts([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [addMode, form.full_name, form.email, division]);

  const { data: countries = [] } = useQuery({
    queryKey: ['countries'],
    queryFn: async () => (await api.get('/countries')).data,
  });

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
    data: contacts = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['contacts', division, search],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (division) p.set('division', String(division));
      if (search.trim()) p.set('search', search.trim());
      return (await api.get(`/contacts?${p.toString()}`)).data;
    },
  });

  const regionOptions = useMemo(() => {
    const unique = Array.from(new Set(countries.map((c: any) => c.region).filter(Boolean))) as string[];
    return unique.map((r) => ({ value: r, label: r }));
  }, [countries]);
  const countryOptions = useMemo(
    () => countries.map((c: any) => ({ value: c.country, label: c.country, sublabel: c.region })),
    [countries],
  );
  const selectedRegions = useMemo(() => {
    const entry = columnFilters.find((f) => f.id === 'effective_region');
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
  const companyOptions = useMemo(
    () => companies.map((c: any) => ({ value: String(c.id), label: c.name, sublabel: c.country })),
    [companies],
  );
  const userNameOptions = useMemo(
    () => users.map((u: any) => ({ value: u.full_name, label: u.full_name, sublabel: u.email })),
    [users],
  );

  const displayedContacts = useMemo(() => {
    if (!onlyMine || !user?.id) return contacts;
    const uid = Number(user.id);
    return contacts.filter(
      (ct: any) => Number(ct.sales_person_id) === uid || Number(ct.account_holder_id) === uid,
    );
  }, [contacts, onlyMine, user?.id]);

  const columns = useMemo<ColumnDef<any, any>[]>(
    () => [
      {
        id: 'full_name',
        accessorKey: 'full_name',
        header: 'Name',
        cell: ({ row }) => (
          <div>
            <div className="font-bold text-ink">{row.original.full_name}</div>
            {row.original.title ? (
              <div className="text-[10px] text-muted">{row.original.title}</div>
            ) : null}
          </div>
        ),
      },
      {
        id: 'company_name',
        accessorKey: 'company_name',
        header: 'Company',
        cell: ({ getValue }) =>
          getValue() || <StatusChip label="Exhibition / Individual" tone="warning" />,
      },
      {
        id: 'customer_type',
        accessorKey: 'customer_type',
        header: 'Type',
        cell: ({ getValue }) => (
          <StatusChip label={String(getValue() || 'POTENTIAL')} tone={customerTypeTone(getValue())} />
        ),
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
      { id: 'email', accessorKey: 'email', header: 'Email', cell: ({ getValue }) => getValue() || '—' },
      { id: 'phone', accessorKey: 'phone', header: 'Phone', cell: ({ getValue }) => getValue() || '—' },
      {
        id: 'whatsapp_number',
        accessorKey: 'whatsapp_number',
        header: 'WhatsApp / LinkedIn',
        cell: ({ row }) => {
          const wa = waUrl(row.original.whatsapp_number);
          const li = safeHttpUrl(row.original.linkedin);
          if (!wa && !li) return '—';
          return (
            <div className="flex items-center gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
              {wa ? (
                <a
                  href={wa}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#067647] font-semibold hover:underline"
                >
                  WA: {row.original.whatsapp_number}
                </a>
              ) : null}
              {li ? (
                <a
                  href={li}
                  target="_blank"
                  rel="noreferrer"
                  className="text-brand-text font-semibold hover:underline"
                >
                  LinkedIn
                </a>
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'effective_country',
        accessorKey: 'effective_country',
        header: 'Country',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'effective_region',
        accessorKey: 'effective_region',
        header: 'Region',
        cell: ({ getValue }) => getValue() || '—',
      },
      { id: 'role_tag', accessorKey: 'role_tag', header: 'Role', cell: ({ getValue }) => getValue() || '—' },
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
        id: 'owner_name',
        accessorKey: 'owner_name',
        header: 'Owner',
        cell: ({ getValue }) => getValue() || '—',
      },
    ],
    [],
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.email.trim() && !form.phone.trim() && !form.whatsapp_number.trim()) {
      setError('Either an email address, phone number, or WhatsApp number is required.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/contacts', {
        ...form,
        company_id: addMode === 'full' && form.company_id ? Number(form.company_id) : null,
      });
      setAddMode(null);
      setForm({
        company_id: '',
        full_name: '',
        title: '',
        role_tag: 'PRIMARY',
        email: '',
        phone: '',
        whatsapp_number: '',
        linkedin: '',
        country: 'Canada',
        lead_source: 'Exhibition',
        notes: '',
      });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['companies'] });
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Failed to add contact.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContact) return;
    setSaving(true);
    try {
      await api.patch(`/contacts/${editingContact.id}`, {
        full_name: editingContact.full_name,
        title: editingContact.title,
        email: editingContact.email,
        phone: editingContact.phone,
        whatsapp_number: editingContact.whatsapp_number,
        linkedin: editingContact.linkedin,
        company_id: editingContact.company_id || null,
        role_tag: editingContact.role_tag,
        country: editingContact.effective_country || editingContact.country,
        do_not_email: editingContact.do_not_email,
      });
      setEditingContact(null);
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['companies'] });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingContact || !window.confirm(`Soft-delete "${editingContact.full_name}"?`)) return;
    await api.delete(`/contacts/${editingContact.id}`);
    setEditingContact(null);
    qc.invalidateQueries({ queryKey: ['contacts'] });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">People &amp; Exhibition Leads</h1>
          <p className="text-[11px] text-muted">
            {displayedContacts.length} contact(s) · Click any row to edit or attach to a company
          </p>
        </div>
        {canEditPeople ? (
          <div className="flex items-center gap-2">
            <Button
              variant="tonal"
              size="sm"
              onClick={() => {
                setError('');
                setForm((prev) => ({
                  ...prev,
                  company_id: '',
                  role_tag: 'PRIMARY',
                  lead_source: 'Exhibition',
                }));
                setAddMode('quick');
              }}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Exhibition Quick-Add
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setError('');
                setAddMode('full');
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Person
            </Button>
          </div>
        ) : null}
      </div>

      <DataTable
        screenKey="people"
        data={displayedContacts}
        columns={columns}
        loading={isLoading || (isFetching && contacts.length === 0)}
        error={isError}
        onRetry={() => refetch()}
        columnFilters={columnFilters}
        onColumnFiltersChange={setColumnFilters}
        onRowClick={(row) => setEditingContact({ ...row })}
        toolbarExtra={
          <>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, company, rep..."
              className="h-7 rounded-full border border-border px-3 text-xs bg-surface-subtle focus:outline-none focus:border-brand w-52"
            />
            <button
              type="button"
              aria-pressed={onlyMine}
              onClick={() => setOnlyMine((v) => !v)}
              title="Show only people whose company lists you as Sales Person or Account Holder"
              className={`inline-flex items-center gap-1 h-7 rounded-full border px-2.5 text-xs transition-colors ${
                onlyMine
                  ? 'bg-brand-soft text-brand-text border-brand/40 font-semibold'
                  : 'bg-surface-subtle text-muted border-border hover:text-ink'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              My People
            </button>
            <SearchSelect
              size="sm"
              value={regionFilter}
              onChange={setRegionFilter}
              options={regionOptions}
              placeholder="All Regions"
              className="w-36"
            />
            <SearchSelect
              size="sm"
              value={countryFilter}
              onChange={setCountryFilter}
              options={toolbarCountryOptions}
              placeholder="All Countries"
              className="w-40"
            />
            <SearchSelect
              size="sm"
              value={salesPersonFilter}
              onChange={setSalesPersonFilter}
              options={userNameOptions}
              placeholder="All Sales Persons"
              className="w-40"
            />
            <SearchSelect
              size="sm"
              value={accountHolderFilter}
              onChange={setAccountHolderFilter}
              options={userNameOptions}
              placeholder="All Account Holders"
              className="w-40"
            />
          </>
        }
      />

      {/* Edit / Attach Contact Modal */}
      <Modal
        open={Boolean(editingContact)}
        onClose={() => setEditingContact(null)}
        title="Edit Contact"
        footer={
          <div className="w-full flex items-center justify-between">
            {canFullPeople ? (
              <Button variant="danger" size="sm" onClick={handleDelete}>
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button variant="outlined" onClick={() => setEditingContact(null)}>
                {canEditPeople ? 'Cancel' : 'Close'}
              </Button>
              {canEditPeople ? (
                <Button type="submit" form="edit-contact-form" variant="primary" loading={saving}>
                  Save Changes
                </Button>
              ) : null}
            </div>
          </div>
        }
      >
        {editingContact ? (
          <form id="edit-contact-form" onSubmit={handleSaveEdit} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-ink block mb-1">Full Name *</label>
                <input
                  required
                  value={editingContact.full_name || ''}
                  onChange={(e) =>
                    setEditingContact({ ...editingContact, full_name: e.target.value })
                  }
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Title</label>
                <input
                  value={editingContact.title || ''}
                  onChange={(e) => setEditingContact({ ...editingContact, title: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Email</label>
                <input
                  type="email"
                  value={editingContact.email || ''}
                  onChange={(e) => setEditingContact({ ...editingContact, email: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Phone</label>
                <input
                  value={editingContact.phone || ''}
                  onChange={(e) => setEditingContact({ ...editingContact, phone: e.target.value })}
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">WhatsApp Number</label>
                <input
                  value={editingContact.whatsapp_number || ''}
                  onChange={(e) =>
                    setEditingContact({ ...editingContact, whatsapp_number: e.target.value })
                  }
                  placeholder="+94 77..."
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">LinkedIn URL</label>
                <input
                  value={editingContact.linkedin || ''}
                  onChange={(e) =>
                    setEditingContact({ ...editingContact, linkedin: e.target.value })
                  }
                  placeholder="https://linkedin.com/in/..."
                  className="w-full h-8 rounded-lg border border-border px-2.5"
                />
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">Role</label>
                <select
                  value={editingContact.role_tag || 'OTHER'}
                  onChange={(e) =>
                    setEditingContact({ ...editingContact, role_tag: e.target.value })
                  }
                  className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                >
                  <option value="PRIMARY">Primary</option>
                  <option value="PURCHASING">Purchasing</option>
                  <option value="MARKETING">Marketing</option>
                  <option value="FINANCE">Finance</option>
                  <option value="LOGISTICS">Logistics</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-ink">Linked Company</label>
                  {editingContact.company_id ? (
                    <button
                      type="button"
                      onClick={() => navigate(`/companies?open=${editingContact.company_id}`)}
                      className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-brand-text hover:underline"
                    >
                      Open Company
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  ) : null}
                </div>
                <SearchSelect
                  value={editingContact.company_id ? String(editingContact.company_id) : ''}
                  onChange={(val) =>
                    setEditingContact({ ...editingContact, company_id: val || null })
                  }
                  options={companyOptions}
                  placeholder="Standalone Exhibition / Individual Lead"
                />
                {editingContact.sales_person_name || editingContact.account_holder_name ? (
                  <div className="mt-2 rounded-lg bg-surface-subtle border border-border-subtle px-2.5 py-1.5 text-[11px] text-muted flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      <strong className="text-ink">Sales Person:</strong>{' '}
                      {editingContact.sales_person_name || '—'}
                    </span>
                    <span>
                      <strong className="text-ink">Account Holder:</strong>{' '}
                      {editingContact.account_holder_name || '—'}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Add Person / Exhibition Quick-Add Modal */}
      <Modal
        open={Boolean(addMode)}
        onClose={() => setAddMode(null)}
        title={addMode === 'quick' ? 'Exhibition Quick-Add (No Company Required)' : 'Add Person'}
        subtitle={
          addMode === 'quick'
            ? 'Fast onboarding for a prospect met at a trade show or referral.'
            : 'Link to an existing company, or leave Company blank for an individual lead.'
        }
        footer={
          <>
            <Button variant="outlined" onClick={() => setAddMode(null)}>
              Cancel
            </Button>
            <Button type="submit" form="quick-person-form" variant="primary" loading={saving}>
              <Plus className="w-3.5 h-3.5" />
              {addMode === 'quick' ? 'Save Prospect' : 'Save Person'}
            </Button>
          </>
        }
      >
        <form id="quick-person-form" onSubmit={handleCreate} className="space-y-3 text-xs">
          {error ? (
            <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] font-semibold">{error}</div>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {addMode === 'full' ? (
              <div className="sm:col-span-2">
                <label className="font-bold text-ink block mb-1">Company (optional)</label>
                <SearchSelect
                  value={form.company_id}
                  onChange={(val) => {
                    const comp = companies.find((c: any) => String(c.id) === val);
                    setForm({
                      ...form,
                      company_id: val,
                      country: comp?.country || form.country,
                    });
                  }}
                  options={companyOptions}
                  placeholder="Select company (or leave blank for exhibition lead)..."
                />
              </div>
            ) : null}
            <div className={addMode === 'quick' ? 'sm:col-span-2' : ''}>
              <label className="font-bold text-ink block mb-1">Full Name *</label>
              <input
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            {addMode === 'full' ? (
              <>
                <div>
                  <label className="font-bold text-ink block mb-1">Title</label>
                  <input
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="e.g. Purchasing Manager"
                    className="w-full h-8 rounded-lg border border-border px-2.5"
                  />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">Role</label>
                  <select
                    value={form.role_tag}
                    onChange={(e) => setForm({ ...form, role_tag: e.target.value })}
                    className="w-full h-8 rounded-lg border border-border px-2 bg-white"
                  >
                    <option value="PRIMARY">Primary</option>
                    <option value="PURCHASING">Purchasing</option>
                    <option value="MARKETING">Marketing</option>
                    <option value="FINANCE">Finance</option>
                    <option value="LOGISTICS">Logistics</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
              </>
            ) : null}
            <div>
              <label className="font-bold text-ink block mb-1">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">Phone</label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">WhatsApp Number</label>
              <input
                value={form.whatsapp_number}
                onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
                placeholder="+94 77..."
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1">LinkedIn URL</label>
              <input
                value={form.linkedin}
                onChange={(e) => setForm({ ...form, linkedin: e.target.value })}
                placeholder="https://linkedin.com/in/..."
                className="w-full h-8 rounded-lg border border-border px-2.5"
              />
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
              <label className="font-bold text-ink block mb-1">Lead Source</label>
              <input
                value={form.lead_source}
                onChange={(e) => setForm({ ...form, lead_source: e.target.value })}
                className="w-full h-8 rounded-lg border border-border px-2.5"
                placeholder="e.g. Exhibition - Interzum"
              />
            </div>
          </div>
          {dupContacts.length > 0 ? (
            <div className="p-2.5 rounded-lg bg-[#FFFBEB] border border-[#F59E0B] text-[#92400E] space-y-1.5">
              <div className="font-bold flex items-center justify-between gap-2">
                <span className="flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Similar contacts already in CRM ({dupContacts.length})
                </span>
                <span className="text-[10px] font-normal opacity-80">
                  Reference only — same name at another company is allowed
                </span>
              </div>
              <div className="space-y-1">
                {dupContacts.map((m, idx) => (
                  <div
                    key={m.id ?? `restricted-${idx}`}
                    className="flex items-center justify-between gap-2 bg-white/70 rounded px-2 py-1"
                  >
                    <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                      <StatusChip
                        label={`${m.similarity}% match`}
                        tone={
                          m.similarity >= 90
                            ? 'danger'
                            : m.similarity >= 80
                              ? 'warning'
                              : 'neutral'
                        }
                      />
                      <strong className="text-ink">{m.full_name}</strong>
                      {!m.restricted ? (
                        <span className="text-[11px] opacity-85">
                          {[m.company_name || 'No company', m.email, m.country]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : null}
                    </div>
                    {!m.restricted && m.company_id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAddMode(null);
                          navigate(`/companies?open=${m.company_id}`);
                        }}
                        className="underline font-bold shrink-0 text-[11px]"
                      >
                        Open Company
                      </button>
                    ) : m.restricted ? (
                      <span className="text-[10px] text-muted shrink-0">Another team</span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </form>
      </Modal>
    </div>
  );
};
