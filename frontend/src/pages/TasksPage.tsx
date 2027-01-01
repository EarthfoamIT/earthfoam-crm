import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Calendar, CheckSquare, Clock, Plus, Square } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, Modal, SearchSelect, Skeleton, StatusChip } from '@/components/ui';
import { formatDate } from '@/lib/date';

export const TasksPage: React.FC = () => {
  const { division } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'overdue' | 'today' | 'open' | 'completed'>('open');
  const [repFilter, setRepFilter] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    subject: '',
    body: '',
    opportunity_id: '',
    company_id: '',
    due_at: '',
  });

  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['crm-tasks'],
    queryFn: async () => (await api.get('/tasks')).data,
  });

  const { data: companies = [] } = useQuery({
    queryKey: ['companies-mini', division],
    queryFn: async () =>
      (await api.get(`/companies/options${division ? `?division=${division}` : ''}`)).data,
  });

  const { data: openOpps = [] } = useQuery({
    queryKey: ['opportunities-mini', division],
    queryFn: async () =>
      (await api.get(`/opportunities?status=OPEN${division ? `&division=${division}` : ''}`)).data,
  });

  const todayStr = new Date().toISOString().slice(0, 10);

  const overdueCount = useMemo(
    () =>
      tasks.filter(
        (t: any) =>
          (!repFilter || String(t.assigned_to_name || '') === repFilter) &&
          !t.completed_at &&
          t.due_at &&
          String(t.due_at).slice(0, 10) < todayStr,
      ).length,
    [tasks, repFilter, todayStr],
  );

  const availableReps = useMemo(() => {
    const names = new Set<string>();
    for (const t of tasks as any[]) {
      if (t.assigned_to_name) names.add(String(t.assigned_to_name));
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [tasks]);

  const filtered = useMemo(() => {
    return tasks.filter((t: any) => {
      if (repFilter && String(t.assigned_to_name || '') !== repFilter) return false;
      const done = Boolean(t.completed_at);
      if (filter === 'completed') return done;
      if (done) return false;
      const due = t.due_at ? String(t.due_at).slice(0, 10) : null;
      if (filter === 'overdue') return Boolean(due && due < todayStr);
      if (filter === 'today') return due === todayStr;
      return true;
    });
  }, [tasks, filter, repFilter, todayStr]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/activities', {
        activity_type: 'TASK',
        subject: form.subject,
        body: form.body || null,
        opportunity_id: form.opportunity_id ? Number(form.opportunity_id) : null,
        company_id: form.company_id ? Number(form.company_id) : null,
        due_at: form.due_at || null,
      });
      setCreateOpen(false);
      setForm({ subject: '', body: '', opportunity_id: '', company_id: '', due_at: '' });
      qc.invalidateQueries({ queryKey: ['crm-tasks'] });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">Follow-Ups</h1>
          <p className="text-[11px] text-muted">
            Daily queue of scheduled follow-ups across your opportunities and companies
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="w-3.5 h-3.5" />
          New Follow-Up
        </Button>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        {[
          { id: 'overdue', label: overdueCount > 0 ? `Overdue (${overdueCount})` : 'Overdue' },
          { id: 'today', label: 'Today' },
          { id: 'open', label: 'Open' },
          { id: 'completed', label: 'Completed' },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id as any)}
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              filter === f.id
                ? 'bg-brand-solid text-white'
                : 'bg-white border border-border text-muted hover:text-ink'
            }`}
          >
            {f.label}
          </button>
        ))}
        {availableReps.length > 1 ? (
          <select
            value={repFilter}
            onChange={(e) => setRepFilter(e.target.value)}
            aria-label="Filter tasks by rep"
            className="h-7 rounded-full border border-border bg-white px-2.5 text-xs text-body ml-auto"
          >
            <option value="">All Reps</option>
            {availableReps.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <Card>
        <div className="divide-y divide-border-subtle text-xs">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={`sk-task-${i}`} className="py-2.5 flex items-center justify-between gap-3">
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3.5 w-64" />
                  <Skeleton className="h-2.5 w-44" />
                </div>
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            ))
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-muted">
              No follow-ups in this view. Schedule follow-ups directly inside any Opportunity!
            </div>
          ) : (
            filtered.map((t: any) => {
              const done = Boolean(t.completed_at);
              const due = t.due_at ? String(t.due_at).slice(0, 10) : null;
              const overdue = !done && Boolean(due && due < todayStr);
              const isToday = !done && due === todayStr;
              const daysIdle = Number(t.days_idle || 0);
              return (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <button
                      onClick={async () => {
                        await api.patch(`/tasks/${t.id}/toggle`);
                        qc.invalidateQueries({ queryKey: ['crm-tasks'] });
                        qc.invalidateQueries({ queryKey: ['opportunities'] });
                      }}
                      className="mt-0.5 text-brand-text hover:text-brand-solid shrink-0"
                    >
                      {done ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                    <div className="min-w-0 space-y-0.5">
                      <div className={`font-bold ${done ? 'line-through text-muted' : 'text-ink'}`}>
                        {t.subject}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap text-muted">
                        <span>
                          {[t.company_name, t.opportunity_title, t.assigned_to_name]
                            .filter(Boolean)
                            .join(' · ') || 'General'}
                        </span>
                        {t.stage_name ? <StatusChip label={t.stage_name} tone="brand" /> : null}
                        {t.opportunity_id && daysIdle >= 14 ? (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              daysIdle >= 30
                                ? 'bg-[#FDE8E7] text-[#B42318]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                            }`}
                          >
                            <Clock className="w-2.5 h-2.5" />
                            {daysIdle}d idle
                          </span>
                        ) : null}
                      </div>
                      {t.body ? <div className="text-muted">{t.body}</div> : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {due ? (
                      <StatusChip
                        label={formatDate(due)}
                        tone={overdue ? 'danger' : isToday ? 'warning' : 'neutral'}
                      />
                    ) : (
                      <Calendar className="w-3.5 h-3.5 text-muted" />
                    )}
                    {t.opportunity_id ? (
                      <Button
                        size="sm"
                        variant="tonal"
                        onClick={() => navigate(`/opportunities?open=${t.opportunity_id}`)}
                      >
                        Open Deal
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Button>
                    ) : t.company_id ? (
                      <Button
                        size="sm"
                        variant="outlined"
                        onClick={() => navigate(`/companies?open=${t.company_id}`)}
                      >
                        View Company
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Follow-Up"
        maxWidth="sm"
        footer={
          <>
            <Button variant="outlined" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-task-form" variant="primary" loading={saving}>
              Schedule Follow-Up
            </Button>
          </>
        }
      >
        <form id="new-task-form" onSubmit={handleCreate} className="space-y-3 text-xs">
          <div>
            <label className="font-bold text-ink block mb-1">Opportunity (recommended)</label>
            <SearchSelect
              value={form.opportunity_id}
              onChange={(val) => {
                const opp = openOpps.find((o: any) => String(o.id) === val);
                setForm({
                  ...form,
                  opportunity_id: val,
                  company_id: opp?.company_id ? String(opp.company_id) : form.company_id,
                });
              }}
              options={openOpps.map((o: any) => ({
                value: String(o.id),
                label: o.title,
                sublabel: [o.company_name, o.stage_name].filter(Boolean).join(' · '),
              }))}
              placeholder="Link to an open opportunity..."
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Company</label>
            <SearchSelect
              value={form.company_id}
              onChange={(val) => setForm({ ...form, company_id: val })}
              options={companies.map((c: any) => ({
                value: String(c.id),
                label: c.name,
                sublabel: c.country,
              }))}
              placeholder="Optional company..."
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Follow-Up Action *</label>
            <input
              required
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              placeholder="e.g. Follow up on Araam sample feedback"
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Due Date</label>
            <input
              type="date"
              value={form.due_at}
              onChange={(e) => setForm({ ...form, due_at: e.target.value })}
              className="w-full h-8 rounded-lg border border-border px-2.5"
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Notes</label>
            <textarea
              rows={2}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              className="w-full rounded-lg border border-border p-2"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};
