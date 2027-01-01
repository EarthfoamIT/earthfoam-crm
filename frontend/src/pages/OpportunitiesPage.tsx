import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ColumnDef } from '@tanstack/react-table';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  ArrowRightLeft,
  Bell,
  Calendar,
  CheckSquare,
  Clock,
  Kanban,
  MessageSquareText,
  Phone,
  Plus,
  Square,
  Table2,
  Trash2,
  Users,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import { Button, DataTable, Modal, SearchSelect, Skeleton, StatusChip } from '@/components/ui';
import { formatDate, formatDateTime } from '@/lib/date';

function formatDueBadge(opp: any) {
  const today = new Date().toISOString().slice(0, 10);
  const due = opp.next_followup_at ? String(opp.next_followup_at).slice(0, 10) : null;
  if (due) {
    if (due < today) return { label: `Overdue: ${formatDate(due)}`, cls: 'bg-[#FDE8E7] text-[#B42318]' };
    if (due === today) return { label: 'Follow-up today', cls: 'bg-[#FEF3C7] text-[#92400E]' };
    return { label: `Follow-up: ${formatDate(due)}`, cls: 'bg-[#E0F2FE] text-[#075985]' };
  }
  const openCount = Number(opp.open_followup_count || 0);
  if (openCount > 0) {
    return {
      label: `${openCount} follow-up${openCount > 1 ? 's' : ''}`,
      cls: 'bg-surface-muted text-body',
    };
  }
  if (opp.status === 'OPEN') {
    return { label: 'No follow-up set', cls: 'text-muted' };
  }
  return null;
}

const OppCardBody: React.FC<{ opp: any; dragging?: boolean }> = ({ opp, dragging }) => {
  const isOverdue =
    opp.status === 'OPEN' &&
    opp.expected_close_date &&
    new Date(opp.expected_close_date) < new Date();
  const daysInStage = Number(opp.days_in_stage ?? 0);
  const followUpBadge = formatDueBadge(opp);

  return (
    <div
      className={`bg-white rounded-xl border p-2.5 space-y-1.5 ${
        dragging
          ? 'border-brand shadow-2xl rotate-1 ring-2 ring-brand/40'
          : 'border-border-subtle shadow-sm hover:border-brand/50'
      }`}
    >
      <div className="flex items-start justify-between gap-1.5">
        <div className="text-xs font-extrabold text-ink leading-snug line-clamp-2">{opp.title}</div>
        {opp.status === 'OPEN' ? (
          <span
            title={`${daysInStage} days in current stage`}
            className={`shrink-0 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
              daysInStage >= 30
                ? 'bg-[#FDE8E7] text-[#B42318]'
                : daysInStage >= 14
                  ? 'bg-[#FEF3C7] text-[#92400E]'
                  : 'bg-surface-muted text-muted'
            }`}
          >
            <Clock className="w-2.5 h-2.5" />
            {daysInStage}d in stage
          </span>
        ) : null}
      </div>
      <div className="text-[11px] text-muted truncate">
        {opp.company_name || opp.contact_name || '—'} · {opp.company_country || '—'}
      </div>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-xs font-extrabold text-ink">
          {opp.currency} {Number(opp.amount || 0).toLocaleString()}
        </span>
        <StatusChip label={`${opp.win_probability}%`} tone="brand" />
      </div>
      {opp.latest_note ? (
        <div className="text-[10px] text-body bg-surface-subtle rounded px-1.5 py-1 line-clamp-1 flex items-center gap-1">
          <MessageSquareText className="w-2.5 h-2.5 text-brand-text shrink-0" />
          <span className="truncate">{opp.latest_note}</span>
        </div>
      ) : null}
      {followUpBadge ? (
        <div className="flex items-center gap-1">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${followUpBadge.cls}`}
          >
            <Bell className="w-2.5 h-2.5" />
            {followUpBadge.label}
          </span>
        </div>
      ) : null}
      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border-subtle">
        <span
          className={`inline-flex items-center gap-1 ${
            isOverdue ? 'text-[#B42318] font-bold' : 'text-muted'
          }`}
        >
          <Calendar className="w-3 h-3" />
          {formatDate(opp.expected_close_date, 'No date')}
        </span>
        <span className="text-muted truncate max-w-[105px]">{opp.owner_name || '—'}</span>
      </div>
    </div>
  );
};

const KanbanCard: React.FC<{ opp: any; onOpen: (opp: any) => void }> = ({ opp, onOpen }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `opp-${opp.id}`,
    data: { opp },
  });

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => {
        if (!isDragging) onOpen(opp);
      }}
      className={`cursor-grab active:cursor-grabbing transition-opacity ${
        isDragging ? 'opacity-25' : 'opacity-100'
      }`}
    >
      <OppCardBody opp={opp} />
    </div>
  );
};

const KanbanColumn: React.FC<{
  stage: any;
  opps: any[];
  onOpenOpp: (opp: any) => void;
}> = ({ stage, opps, onOpenOpp }) => {
  const { setNodeRef, isOver } = useDroppable({ id: `stage-${stage.id}` });
  const totalUsd = opps.reduce((s, o) => s + Number(o.amount_usd || 0), 0);
  const weightedUsd = opps.reduce(
    (s, o) => s + (Number(o.amount_usd || 0) * Number(o.win_probability || 0)) / 100,
    0,
  );

  return (
    <div
      ref={setNodeRef}
      className={`w-64 shrink-0 snap-start rounded-xl border p-2 flex flex-col max-h-[calc(100vh-145px)] transition-colors ${
        isOver ? 'bg-brand-bg/50 border-brand border-dashed' : 'bg-surface-muted border-border-subtle'
      }`}
    >
      <div className="px-1 pb-2 border-b border-border-subtle mb-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold text-ink truncate">{stage.stage_name}</span>
          <StatusChip label={String(opps.length)} tone="neutral" />
        </div>
        <div className="text-[11px] text-muted mt-0.5">
          ${Math.round(totalUsd).toLocaleString()} · Wtd ${Math.round(weightedUsd).toLocaleString()}
        </div>
      </div>
      <div className="space-y-2 overflow-y-auto flex-1 pr-0.5">
        {opps.map((o) => (
          <KanbanCard key={o.id} opp={o} onOpen={onOpenOpp} />
        ))}
      </div>
    </div>
  );
};

export const OpportunitiesPage: React.FC = () => {
  const { division, user } = useAuth();
  const canEditOpps = canAccess(user, 'opportunities', 'EDIT');
  const canFullOpps = canAccess(user, 'opportunities', 'FULL');
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingOpp, setEditingOpp] = useState<any | null>(null);
  const [oppTab, setOppTab] = useState<'followups' | 'details'>('followups');
  const [timelineFilter, setTimelineFilter] = useState<'ALL' | 'STAGE_CHANGE' | 'FOLLOWUPS' | 'NOTES'>('ALL');
  const [editingStageNoteId, setEditingStageNoteId] = useState<number | null>(null);
  const [stageNoteDraft, setStageNoteDraft] = useState('');
  const [savingStageNote, setSavingStageNote] = useState(false);
  const [actionMode, setActionMode] = useState<'log' | 'schedule'>('log');
  const [activeDragOpp, setActiveDragOpp] = useState<any | null>(null);
  const [stageMove, setStageMove] = useState<{
    oppId: number;
    oppTitle: string;
    stageId: number;
    stageName: string;
    isLost: boolean;
  } | null>(null);
  const [stageNote, setStageNote] = useState('');
  const [logForm, setLogForm] = useState({
    type: 'CALL' as 'CALL' | 'NOTE' | 'MEETING',
    subject: '',
    body: '',
    next_due_at: '',
    next_subject: '',
  });
  const [schedForm, setSchedForm] = useState({
    subject: '',
    due_at: '',
    body: '',
  });
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    company_id: '',
    title: '',
    amount: '15000',
    currency: division === 7 ? 'LKR' : 'USD',
    win_probability: '25',
    expected_close_date: '',
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const { data: stages = [] } = useQuery({
    queryKey: ['stages', division],
    queryFn: async () => (await api.get(`/stages${division ? `?division=${division}` : ''}`)).data,
  });

  const { data: opps = [], isLoading } = useQuery({
    queryKey: ['opportunities', division],
    queryFn: async () =>
      (await api.get(`/opportunities${division ? `?division=${division}` : ''}`)).data,
  });

  const { data: companies = [] } = useQuery({
    queryKey: ['companies-mini', division],
    queryFn: async () =>
      (await api.get(`/companies/options${division ? `?division=${division}` : ''}`)).data,
  });

  const { data: oppActivities = [] } = useQuery({
    queryKey: ['opp-activities', editingOpp?.id],
    enabled: Boolean(editingOpp?.id),
    queryFn: async () => (await api.get(`/opportunities/${editingOpp.id}/activities`)).data,
  });

  useEffect(() => {
    const openId = searchParams.get('open');
    if (!openId || opps.length === 0) return;
    const match = opps.find((o: any) => Number(o.id) === Number(openId));
    if (match) {
      setEditingOpp({ ...match });
      setOppTab('followups');
      const next = new URLSearchParams(searchParams);
      next.delete('open');
      setSearchParams(next, { replace: true });
    }
  }, [opps, searchParams, setSearchParams]);

  const openOpportunity = (opp: any) => {
    setEditingOpp({ ...opp });
    setOppTab('followups');
    setActionMode('log');
  };

  const moveStage = async (oppId: number, stageId: number, noteText?: string, isLost?: boolean) => {
    const targetStage = stages.find((s: any) => Number(s.id) === stageId);
    // Optimistic cache update so card snaps into target box immediately
    qc.setQueryData(['opportunities', division], (old: any[] = []) =>
      old.map((o) =>
        Number(o.id) === oppId
          ? {
              ...o,
              stage_id: stageId,
              stage_name: targetStage?.stage_name || o.stage_name,
              win_probability: targetStage?.default_win_pct ?? o.win_probability,
              latest_note: noteText?.trim() || o.latest_note,
            }
          : o,
      ),
    );
    await api.patch(`/opportunities/${oppId}/stage`, {
      stage_id: stageId,
      lost_reason: isLost ? noteText : undefined,
      note: noteText,
    });
    qc.invalidateQueries({ queryKey: ['opportunities'] });
    qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
  };

  const handleDragStart = (event: DragStartEvent) => {
    if (!canEditOpps) return;
    const opp = event.active.data.current?.opp || null;
    setActiveDragOpp(opp);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveDragOpp(null);
    if (!canEditOpps) return;
    const { active, over } = event;
    if (!over) return;
    const oppId = Number(String(active.id).replace('opp-', ''));
    const stageId = Number(String(over.id).replace('stage-', ''));
    if (!oppId || !stageId) return;
    const opp = opps.find((o: any) => Number(o.id) === oppId);
    if (!opp || Number(opp.stage_id) === stageId) return;

    const targetStage = stages.find((s: any) => Number(s.id) === stageId);
    if (targetStage?.is_lost) {
      setStageNote('');
      setStageMove({
        oppId,
        oppTitle: opp.title,
        stageId,
        stageName: targetStage.stage_name || 'Lost',
        isLost: true,
      });
      return;
    }

    await moveStage(oppId, stageId);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/opportunities', {
        company_id: Number(form.company_id),
        title: form.title,
        amount: Number(form.amount || 0),
        currency: form.currency,
        win_probability: Number(form.win_probability || 20),
        expected_close_date: form.expected_close_date || null,
        erp_company_id: division || 3,
      });
      setCreateOpen(false);
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOpp) return;
    setSaving(true);
    try {
      await api.patch(`/opportunities/${editingOpp.id}`, {
        title: editingOpp.title,
        amount: Number(editingOpp.amount || 0),
        currency: editingOpp.currency,
        win_probability: Number(editingOpp.win_probability || 0),
        expected_close_date: editingOpp.expected_close_date || null,
        visibility: editingOpp.visibility,
      });
      setEditingOpp(null);
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOpp = async () => {
    if (!editingOpp || !window.confirm(`Soft-delete "${editingOpp.title}"?`)) return;
    await api.delete(`/opportunities/${editingOpp.id}`);
    setEditingOpp(null);
    qc.invalidateQueries({ queryKey: ['opportunities'] });
  };

  const columns = useMemo<ColumnDef<any, any>[]>(
    () => [
      { id: 'title', accessorKey: 'title', header: 'Opportunity' },
      { id: 'company_name', accessorKey: 'company_name', header: 'Company' },
      {
        id: 'stage_name',
        accessorKey: 'stage_name',
        header: 'Stage',
        cell: ({ getValue }) => <StatusChip label={String(getValue() || '')} tone="brand" />,
      },
      {
        id: 'amount',
        accessorKey: 'amount',
        header: 'Value',
        cell: ({ row }) => `${row.original.currency} ${Number(row.original.amount).toLocaleString()}`,
      },
      {
        id: 'win_probability',
        accessorKey: 'win_probability',
        header: 'Win %',
        cell: ({ getValue }) => `${getValue()}%`,
      },
      {
        id: 'expected_close_date',
        accessorKey: 'expected_close_date',
        header: 'Close Date',
        cell: ({ getValue }) => formatDate(getValue()),
      },
      {
        id: 'next_followup_at',
        accessorKey: 'next_followup_at',
        header: 'Next Follow-up',
        cell: ({ row }) => {
          const badge = formatDueBadge(row.original);
          if (!badge) return '—';
          return (
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
              {badge.label}
            </span>
          );
        },
      },
      {
        id: 'days_in_stage',
        accessorKey: 'days_in_stage',
        header: 'In Stage',
        cell: ({ row }) => {
          const d = Number(row.original.days_in_stage ?? 0);
          return (
            <span className={d >= 30 ? 'text-[#B42318] font-bold' : d >= 14 ? 'text-[#92400E] font-semibold' : 'text-muted'}>
              {d}d
            </span>
          );
        },
      },
      {
        id: 'days_idle',
        accessorKey: 'days_idle',
        header: 'Last Activity',
        cell: ({ row }) => `${Number(row.original.days_idle ?? 0)}d ago`,
      },
      { id: 'owner_name', accessorKey: 'owner_name', header: 'Owner' },
    ],
    [],
  );

  const minProbParam = Number(searchParams.get('minProb') || 0);
  const stageIdParam = Number(searchParams.get('stageId') || 0);

  const visibleOpps = useMemo(() => {
    return opps.filter((o: any) => {
      if (minProbParam > 0 && Number(o.win_probability || 0) < minProbParam) return false;
      if (stageIdParam > 0 && Number(o.stage_id) !== stageIdParam) return false;
      return true;
    });
  }, [opps, minProbParam, stageIdParam]);

  const activeStageName = useMemo(() => {
    if (!stageIdParam) return '';
    return stages.find((s: any) => Number(s.id) === stageIdParam)?.stage_name || `Stage #${stageIdParam}`;
  }, [stages, stageIdParam]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink">Opportunities Pipeline</h1>
          <p className="text-xs text-muted">
            Drag cards across stages · Click any card or row to edit
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {minProbParam > 0 || stageIdParam > 0 ? (
            <button
              type="button"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete('minProb');
                next.delete('stageId');
                setSearchParams(next, { replace: true });
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-bg text-brand-text text-xs font-bold hover:opacity-90"
            >
              <span>
                {minProbParam > 0 ? `Win Prob ≥ ${minProbParam}%` : ''}
                {minProbParam > 0 && stageIdParam > 0 ? ' · ' : ''}
                {stageIdParam > 0 ? `Stage: ${activeStageName}` : ''}
              </span>
              <span aria-hidden="true">×</span>
            </button>
          ) : null}
          <div className="flex items-center bg-white border border-border rounded-full p-0.5">
            <button
              onClick={() => setViewMode('kanban')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                viewMode === 'kanban' ? 'bg-brand-solid text-white' : 'text-muted'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              Kanban
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                viewMode === 'table' ? 'bg-brand-solid text-white' : 'text-muted'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Table
            </button>
          </div>
          {canEditOpps ? (
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              New Opportunity
            </Button>
          ) : null}
        </div>
      </div>

      {viewMode === 'kanban' ? (
        isLoading ? (
          <div className="flex gap-2.5 overflow-x-auto pb-3">
            {Array.from({ length: 4 }).map((_, colIdx) => (
              <div
                key={`sk-col-${colIdx}`}
                className="w-72 shrink-0 rounded-xl bg-surface-subtle border border-border-subtle p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-4 w-6 rounded-full" />
                </div>
                <Skeleton className="h-2.5 w-32" />
                {Array.from({ length: 3 }).map((_, cardIdx) => (
                  <div
                    key={`sk-card-${colIdx}-${cardIdx}`}
                    className="p-2.5 rounded-xl bg-white border border-border-subtle space-y-2"
                  >
                    <Skeleton className="h-3.5 w-44" />
                    <Skeleton className="h-3 w-28" />
                    <div className="flex items-center justify-between pt-1">
                      <Skeleton className="h-3 w-16" />
                      <Skeleton className="h-4 w-10 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : (
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-3">
            {stages.map((st: any) => (
              <KanbanColumn
                key={st.id}
                stage={st}
                opps={visibleOpps.filter((o: any) => Number(o.stage_id) === Number(st.id))}
                onOpenOpp={openOpportunity}
              />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {activeDragOpp ? (
              <div className="w-64">
                <OppCardBody opp={activeDragOpp} dragging />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
        )
      ) : (
        <DataTable
          screenKey="opportunities"
          data={visibleOpps}
          columns={columns}
          loading={isLoading}
          onRowClick={openOpportunity}
        />
      )}

      {/* Lost Reason Modal (only when moving to a Lost stage) */}
      <Modal
        open={Boolean(stageMove)}
        onClose={() => setStageMove(null)}
        title={`Mark as "${stageMove?.stageName || 'Lost'}"`}
        subtitle={stageMove?.oppTitle}
        maxWidth="sm"
        footer={
          <>
            <Button variant="outlined" onClick={() => setStageMove(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!stageNote.trim()}
              onClick={async () => {
                if (!stageMove) return;
                await moveStage(stageMove.oppId, stageMove.stageId, stageNote, true);
                setStageMove(null);
              }}
            >
              Confirm Lost
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <label className="font-bold text-ink block">Lost Reason (required) *</label>
          <textarea
            autoFocus
            rows={3}
            value={stageNote}
            onChange={(e) => setStageNote(e.target.value)}
            placeholder="e.g. Price too high, Competitor chosen, Delayed project"
            className="w-full rounded-lg border border-border p-2.5 text-xs focus:outline-none focus:border-brand"
          />
        </div>
      </Modal>

      {/* Opportunity Modal: Follow-ups & Timeline + Deal Details */}
      <Modal
        open={Boolean(editingOpp)}
        onClose={() => setEditingOpp(null)}
        title={editingOpp?.title || 'Opportunity'}
        subtitle={
          editingOpp
            ? `${editingOpp.company_name || editingOpp.contact_name || '—'} · ${editingOpp.stage_name || 'Stage'} · ${editingOpp.days_in_stage ?? 0}d in stage · ${editingOpp.days_idle ?? 0}d since activity`
            : undefined
        }
        maxWidth="lg"
        footer={
          <div className="w-full flex items-center justify-between">
            {canFullOpps ? (
              <Button variant="danger" size="sm" onClick={handleDeleteOpp}>
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              {oppTab === 'details' && canEditOpps ? (
                <>
                  <Button variant="outlined" onClick={() => setEditingOpp(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" form="edit-opp-form" variant="primary" loading={saving}>
                    Save Changes
                  </Button>
                </>
              ) : (
                <Button variant="outlined" onClick={() => setEditingOpp(null)}>
                  Close
                </Button>
              )}
            </div>
          </div>
        }
      >
        {editingOpp ? (
          <div className="space-y-3 text-xs">
            {/* Modal Tabs */}
            <div className="flex items-center gap-1 border-b border-border-subtle pb-2">
              {[
                { id: 'followups', label: 'Follow-ups & Timeline' },
                { id: 'details', label: 'Deal Details' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setOppTab(t.id as 'followups' | 'details')}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    oppTab === t.id
                      ? 'bg-brand-bg text-brand-text'
                      : 'text-muted hover:text-ink hover:bg-surface-muted'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {oppTab === 'followups' ? (
              <div className="space-y-4">
                {/* Open Scheduled Follow-Ups */}
                {(() => {
                  const openTasks = oppActivities.filter(
                    (a: any) => a.activity_type === 'TASK' && !a.completed_at,
                  );
                  const todayStr = new Date().toISOString().slice(0, 10);
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold uppercase tracking-wider text-muted text-[11px]">
                          Open Follow-Ups ({openTasks.length})
                        </span>
                      </div>
                      {openTasks.length === 0 ? (
                        <div className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle text-muted">
                          No follow-up scheduled yet. Log what happened below or schedule a reminder.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {openTasks.map((t: any) => {
                            const due = t.due_at ? String(t.due_at).slice(0, 10) : null;
                            const tone = !due
                              ? 'neutral'
                              : due < todayStr
                                ? 'danger'
                                : due === todayStr
                                  ? 'warning'
                                  : 'info';
                            return (
                              <div
                                key={t.id}
                                className="p-2.5 rounded-xl border border-border-subtle bg-white flex items-start justify-between gap-2"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await api.patch(`/tasks/${t.id}/toggle`);
                                      qc.invalidateQueries({ queryKey: ['opp-activities', editingOpp.id] });
                                      qc.invalidateQueries({ queryKey: ['opportunities'] });
                                      qc.invalidateQueries({ queryKey: ['crm-tasks'] });
                                    }}
                                    className="mt-0.5 text-brand-text hover:text-brand-solid shrink-0"
                                    title="Mark follow-up done"
                                  >
                                    <Square className="w-4 h-4" />
                                  </button>
                                  <div className="min-w-0">
                                    <div className="font-bold text-ink">{t.subject}</div>
                                    {t.body ? <div className="text-muted mt-0.5">{t.body}</div> : null}
                                  </div>
                                </div>
                                {due ? <StatusChip label={formatDate(due)} tone={tone} /> : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Inline Quick Action Panel */}
                <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle space-y-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActionMode('log')}
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        actionMode === 'log'
                          ? 'bg-brand-solid text-white'
                          : 'bg-white border border-border text-muted hover:text-ink'
                      }`}
                    >
                      Log Follow-up
                    </button>
                    <button
                      type="button"
                      onClick={() => setActionMode('schedule')}
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        actionMode === 'schedule'
                          ? 'bg-brand-solid text-white'
                          : 'bg-white border border-border text-muted hover:text-ink'
                      }`}
                    >
                      Schedule Follow-up
                    </button>
                  </div>

                  {actionMode === 'log' ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!logForm.subject.trim()) return;
                        setSaving(true);
                        try {
                          await api.post('/activities', {
                            company_id: editingOpp.company_id || null,
                            opportunity_id: editingOpp.id,
                            activity_type: logForm.type,
                            subject: logForm.subject.trim(),
                            body: logForm.body.trim() || null,
                          });
                          if (logForm.next_due_at) {
                            await api.post('/activities', {
                              company_id: editingOpp.company_id || null,
                              opportunity_id: editingOpp.id,
                              activity_type: 'TASK',
                              subject:
                                logForm.next_subject.trim() || `Follow up on ${editingOpp.title}`,
                              due_at: logForm.next_due_at,
                            });
                          }
                          setLogForm({
                            type: 'CALL',
                            subject: '',
                            body: '',
                            next_due_at: '',
                            next_subject: '',
                          });
                          qc.invalidateQueries({ queryKey: ['opp-activities', editingOpp.id] });
                          qc.invalidateQueries({ queryKey: ['opportunities'] });
                          qc.invalidateQueries({ queryKey: ['crm-tasks'] });
                        } finally {
                          setSaving(false);
                        }
                      }}
                      className="space-y-2"
                    >
                      <div className="flex items-center gap-1.5">
                        {[
                          { id: 'CALL', label: 'Call', icon: Phone },
                          { id: 'NOTE', label: 'Email / WhatsApp / Note', icon: MessageSquareText },
                          { id: 'MEETING', label: 'Meeting', icon: Users },
                        ].map((ch) => {
                          const Icon = ch.icon;
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => setLogForm({ ...logForm, type: ch.id as any })}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                                logForm.type === ch.id
                                  ? 'bg-brand-bg border-brand text-brand-text'
                                  : 'bg-white border-border text-muted hover:text-ink'
                              }`}
                            >
                              <Icon className="w-3 h-3" />
                              {ch.label}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        required
                        value={logForm.subject}
                        onChange={(e) => setLogForm({ ...logForm, subject: e.target.value })}
                        placeholder="e.g. Sent follow-up message on sample sent 200 days ago"
                        className="w-full h-8 rounded-lg border border-border bg-white px-2.5 text-xs focus:outline-none focus:border-brand"
                      />
                      <textarea
                        rows={2}
                        value={logForm.body}
                        onChange={(e) => setLogForm({ ...logForm, body: e.target.value })}
                        placeholder="Outcome / customer feedback (optional)..."
                        className="w-full rounded-lg border border-border bg-white p-2 text-xs focus:outline-none focus:border-brand"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center pt-1">
                        <div className="sm:col-span-4">
                          <label className="text-[11px] font-semibold text-muted block mb-0.5">
                            Schedule next follow-up (optional)
                          </label>
                          <input
                            type="date"
                            value={logForm.next_due_at}
                            onChange={(e) =>
                              setLogForm({ ...logForm, next_due_at: e.target.value })
                            }
                            className="w-full h-8 rounded-lg border border-border bg-white px-2 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <label className="text-[11px] font-semibold text-muted block mb-0.5">
                            Next step label
                          </label>
                          <input
                            value={logForm.next_subject}
                            onChange={(e) =>
                              setLogForm({ ...logForm, next_subject: e.target.value })
                            }
                            placeholder={`Follow up on ${editingOpp.title}`}
                            className="w-full h-8 rounded-lg border border-border bg-white px-2.5 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-3 flex justify-end self-end">
                          <Button type="submit" variant="primary" size="sm" loading={saving}>
                            Save Follow-up
                          </Button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!schedForm.subject.trim()) return;
                        setSaving(true);
                        try {
                          await api.post('/activities', {
                            company_id: editingOpp.company_id || null,
                            opportunity_id: editingOpp.id,
                            activity_type: 'TASK',
                            subject: schedForm.subject.trim(),
                            due_at: schedForm.due_at || null,
                            body: schedForm.body.trim() || null,
                          });
                          setSchedForm({ subject: '', due_at: '', body: '' });
                          qc.invalidateQueries({ queryKey: ['opp-activities', editingOpp.id] });
                          qc.invalidateQueries({ queryKey: ['opportunities'] });
                          qc.invalidateQueries({ queryKey: ['crm-tasks'] });
                        } finally {
                          setSaving(false);
                        }
                      }}
                      className="space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-8">
                          <input
                            required
                            value={schedForm.subject}
                            onChange={(e) =>
                              setSchedForm({ ...schedForm, subject: e.target.value })
                            }
                            placeholder="e.g. Check sample testing feedback"
                            className="w-full h-8 rounded-lg border border-border bg-white px-2.5 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <input
                            type="date"
                            value={schedForm.due_at}
                            onChange={(e) =>
                              setSchedForm({ ...schedForm, due_at: e.target.value })
                            }
                            className="w-full h-8 rounded-lg border border-border bg-white px-2 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        <textarea
                          rows={2}
                          value={schedForm.body}
                          onChange={(e) => setSchedForm({ ...schedForm, body: e.target.value })}
                          placeholder="Reminder notes (optional)..."
                          className="flex-1 rounded-lg border border-border bg-white p-2 text-xs"
                        />
                        <Button type="submit" variant="primary" size="sm" loading={saving}>
                          Schedule
                        </Button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Activity Timeline */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-extrabold uppercase tracking-wider text-muted text-[11px]">
                      Timeline ({oppActivities.length})
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {[
                        { id: 'ALL', label: 'All' },
                        { id: 'STAGE_CHANGE', label: 'Stage Changes' },
                        { id: 'FOLLOWUPS', label: 'Follow-ups' },
                        { id: 'NOTES', label: 'Notes' },
                      ].map((tf) => (
                        <button
                          key={tf.id}
                          type="button"
                          onClick={() => setTimelineFilter(tf.id as any)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            timelineFilter === tf.id
                              ? 'bg-brand-solid text-white'
                              : 'bg-surface-muted text-muted hover:text-ink'
                          }`}
                        >
                          {tf.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-1.5">
                    {oppActivities
                      .filter((a: any) => {
                        if (timelineFilter === 'STAGE_CHANGE') return a.activity_type === 'STAGE_CHANGE';
                        if (timelineFilter === 'FOLLOWUPS')
                          return ['CALL', 'MEETING', 'TASK'].includes(a.activity_type);
                        if (timelineFilter === 'NOTES') return a.activity_type === 'NOTE';
                        return true;
                      })
                      .map((a: any) => {
                        const isStage = a.activity_type === 'STAGE_CHANGE';
                        const isTaskDone = a.activity_type === 'TASK' && Boolean(a.completed_at);
                        const isTaskOpen = a.activity_type === 'TASK' && !a.completed_at;
                        const isCallOrMeet = a.activity_type === 'CALL' || a.activity_type === 'MEETING';
                        const typeLabel = isStage
                          ? 'Stage Change'
                          : a.activity_type === 'CALL'
                            ? 'Call Follow-up'
                            : a.activity_type === 'MEETING'
                              ? 'Meeting'
                              : isTaskDone
                                ? 'Follow-up Done'
                                : isTaskOpen
                                  ? 'Scheduled Follow-up'
                                  : 'Note';
                        const typeTone = isStage
                          ? 'brand'
                          : isTaskDone
                            ? 'success'
                            : isTaskOpen || a.activity_type === 'CALL'
                              ? 'info'
                              : 'neutral';
                        const borderClass = isStage
                          ? 'border-l-4 border-l-brand-solid bg-brand-bg/20'
                          : isTaskDone
                            ? 'border-l-4 border-l-[#15803D] bg-[#F0FDF4]/50'
                            : isTaskOpen || isCallOrMeet
                              ? 'border-l-4 border-l-[#0284C7] bg-[#F0F9FF]/50'
                              : 'border-l-4 border-l-border bg-surface-subtle';
                        const IconComp = isStage
                          ? ArrowRightLeft
                          : a.activity_type === 'CALL'
                            ? Phone
                            : a.activity_type === 'MEETING'
                              ? Users
                              : isTaskDone
                                ? CheckSquare
                                : isTaskOpen
                                  ? Bell
                                  : MessageSquareText;
                        return (
                          <div
                            key={a.id}
                            className={`p-2 rounded-lg border border-border-subtle ${borderClass}`}
                          >
                            <div className="flex items-center justify-between gap-2 font-bold text-ink">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <IconComp className="w-3.5 h-3.5 shrink-0 text-muted" />
                                <StatusChip label={typeLabel} tone={typeTone} />
                                <span className="truncate">{a.subject || a.activity_type}</span>
                              </div>
                              <span className="text-[10px] font-normal text-muted shrink-0">
                                {a.created_by_name} · {formatDateTime(a.created_at)}
                              </span>
                            </div>
                            {isStage && editingStageNoteId === a.id ? (
                              <div className="mt-2 space-y-1.5">
                                <textarea
                                  rows={2}
                                  autoFocus
                                  value={stageNoteDraft}
                                  onChange={(e) => setStageNoteDraft(e.target.value)}
                                  placeholder="Add context for this stage change (e.g., sample specs, quote outcome)..."
                                  className="w-full rounded-lg border border-border bg-white p-2 text-xs focus:outline-none focus:border-brand"
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outlined"
                                    onClick={() => {
                                      setEditingStageNoteId(null);
                                      setStageNoteDraft('');
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    loading={savingStageNote}
                                    onClick={async () => {
                                      setSavingStageNote(true);
                                      try {
                                        await api.patch(`/activities/${a.id}`, {
                                          body: stageNoteDraft,
                                        });
                                        setEditingStageNoteId(null);
                                        setStageNoteDraft('');
                                        qc.invalidateQueries({
                                          queryKey: ['opp-activities', editingOpp.id],
                                        });
                                        qc.invalidateQueries({ queryKey: ['opportunities'] });
                                      } finally {
                                        setSavingStageNote(false);
                                      }
                                    }}
                                  >
                                    Save Note
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <>
                                {a.body ? <p className="text-muted mt-1">{a.body}</p> : null}
                                {isStage ? (
                                  <div className="mt-1 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingStageNoteId(a.id);
                                        setStageNoteDraft(a.body || '');
                                      }}
                                      className="text-[10px] font-semibold text-brand-text hover:underline"
                                    >
                                      {a.body ? 'Edit note' : '+ Add note'}
                                    </button>
                                  </div>
                                ) : null}
                              </>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            ) : (
              <form id="edit-opp-form" onSubmit={handleSaveEdit} className="space-y-3 text-xs">
                <div>
                  <label className="font-bold text-ink block mb-1">Opportunity Title *</label>
                  <input
                    required
                    value={editingOpp.title}
                    onChange={(e) => setEditingOpp({ ...editingOpp, title: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border px-3"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-7 min-w-0">
                    <label className="font-bold text-ink block mb-1">Amount &amp; Currency</label>
                    <div className="flex gap-1.5 min-w-0">
                      <input
                        type="number"
                        min="0"
                        value={editingOpp.amount}
                        onChange={(e) => setEditingOpp({ ...editingOpp, amount: e.target.value })}
                        className="flex-1 min-w-0 w-full h-9 rounded-lg border border-border px-3"
                      />
                      <select
                        value={editingOpp.currency}
                        onChange={(e) =>
                          setEditingOpp({ ...editingOpp, currency: e.target.value })
                        }
                        className="w-20 shrink-0 h-9 rounded-lg border border-border px-2 bg-white font-semibold"
                      >
                        <option value="USD">USD</option>
                        <option value="CAD">CAD</option>
                        <option value="AUD">AUD</option>
                        <option value="EUR">EUR</option>
                        <option value="LKR">LKR</option>
                      </select>
                    </div>
                  </div>
                  <div className="sm:col-span-5 min-w-0">
                    <label className="font-bold text-ink block mb-1">Win Probability (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={editingOpp.win_probability}
                      onChange={(e) =>
                        setEditingOpp({ ...editingOpp, win_probability: e.target.value })
                      }
                      className="w-full h-9 rounded-lg border border-border px-3"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-ink block mb-1">Expected Close Date</label>
                    <input
                      type="date"
                      value={editingOpp.expected_close_date || ''}
                      onChange={(e) =>
                        setEditingOpp({ ...editingOpp, expected_close_date: e.target.value })
                      }
                      className="w-full h-9 rounded-lg border border-border px-3"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-ink block mb-1">Visibility</label>
                    <select
                      value={editingOpp.visibility || 'TEAM'}
                      onChange={(e) =>
                        setEditingOpp({ ...editingOpp, visibility: e.target.value })
                      }
                      className="w-full h-9 rounded-lg border border-border px-2.5 bg-white"
                    >
                      <option value="ALL">Everyone</option>
                      <option value="TEAM">Teams &amp; People</option>
                      <option value="PRIVATE">Private (Assigned Only)</option>
                    </select>
                  </div>
                </div>
              </form>
            )}
          </div>
        ) : null}
      </Modal>

      {/* New Opportunity Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Opportunity"
        footer={
          <>
            <Button variant="outlined" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-opp-form" variant="primary" loading={saving}>
              Create Opportunity
            </Button>
          </>
        }
      >
        <form id="new-opp-form" onSubmit={handleCreate} className="space-y-3 text-xs">
          <div>
            <label className="font-bold text-ink block mb-1">Company *</label>
            <SearchSelect
              value={form.company_id}
              onChange={(val) => setForm({ ...form, company_id: val })}
              options={companies.map((c: any) => ({
                value: String(c.id),
                label: c.name,
                sublabel: c.country,
              }))}
              placeholder="Select company..."
            />
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Opportunity Title *</label>
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full h-9 rounded-lg border border-border px-3"
              placeholder="e.g. Q2 Organic Latex Core Supply"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7 min-w-0">
              <label className="font-bold text-ink block mb-1">Amount &amp; Currency</label>
              <div className="flex gap-1.5 min-w-0">
                <input
                  type="number"
                  min="0"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="flex-1 min-w-0 w-full h-9 rounded-lg border border-border px-3"
                />
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="w-20 shrink-0 h-9 rounded-lg border border-border px-2 bg-white font-semibold"
                >
                  <option value="USD">USD</option>
                  <option value="CAD">CAD</option>
                  <option value="AUD">AUD</option>
                  <option value="EUR">EUR</option>
                  <option value="LKR">LKR</option>
                </select>
              </div>
            </div>
            <div className="sm:col-span-5 min-w-0">
              <label className="font-bold text-ink block mb-1">Win Probability (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                value={form.win_probability}
                onChange={(e) => setForm({ ...form, win_probability: e.target.value })}
                className="w-full h-9 rounded-lg border border-border px-3"
              />
            </div>
          </div>
          <div>
            <label className="font-bold text-ink block mb-1">Expected Close Date</label>
            <input
              type="date"
              value={form.expected_close_date}
              onChange={(e) => setForm({ ...form, expected_close_date: e.target.value })}
              className="w-full h-9 rounded-lg border border-border px-3"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};
