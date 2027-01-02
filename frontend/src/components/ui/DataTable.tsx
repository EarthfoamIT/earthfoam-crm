import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Column,
  ColumnDef,
  ColumnFiltersState,
  ColumnOrderState,
  FilterFn,
  Header,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table';
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowUpDown, Columns3, Filter, GripVertical, Search, X } from 'lucide-react';
import api from '@/lib/api';

type Density = 'compact' | 'comfortable' | 'spacious';

export interface HeaderFilterValue {
  text?: string;
  selected?: string[];
}

function normalizeCellValue(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '(Empty)';
  return String(raw);
}

const smartFilter: FilterFn<any> = (row, columnId, filterValue: HeaderFilterValue | undefined) => {
  if (!filterValue) return true;
  const val = normalizeCellValue(row.getValue(columnId));
  if (filterValue.selected && filterValue.selected.length > 0) {
    if (!filterValue.selected.includes(val)) return false;
  }
  if (filterValue.text && filterValue.text.trim()) {
    if (!val.toLowerCase().includes(filterValue.text.trim().toLowerCase())) return false;
  }
  return true;
};

function ColumnFilterPopover<T>({ column }: { column: Column<T, unknown> }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const filterVal = (column.getFilterValue() as HeaderFilterValue | undefined) || {};
  const isActive = Boolean(
    (filterVal.text && filterVal.text.trim()) ||
      (filterVal.selected && filterVal.selected.length > 0),
  );

  const uniqueEntries = useMemo(() => {
    if (!open) return [];
    const map = column.getFacetedUniqueValues();
    const grouped = new Map<string, number>();
    map.forEach((count, raw) => {
      const label = normalizeCellValue(raw);
      grouped.set(label, (grouped.get(label) || 0) + count);
    });
    const needle = (filterVal.text || '').trim().toLowerCase();
    return Array.from(grouped.entries())
      .filter(([label]) => !needle || label.toLowerCase().includes(needle))
      .sort((a, b) => {
        if (a[0] === '(Empty)') return 1;
        if (b[0] === '(Empty)') return -1;
        return a[0].localeCompare(b[0]);
      })
      .slice(0, 80);
  }, [open, column, filterVal.text]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        popRef.current?.contains(e.target as Node) ||
        btnRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      setPos({
        top: rect.bottom + 6,
        left: Math.min(rect.left, Math.max(8, window.innerWidth - 260)),
      });
    }
    setOpen((v) => !v);
  };

  const toggleValue = (label: string) => {
    const prev = filterVal.selected || [];
    const next = prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label];
    const updated: HeaderFilterValue = { ...filterVal, selected: next };
    if (!updated.text?.trim() && (!updated.selected || updated.selected.length === 0)) {
      column.setFilterValue(undefined);
    } else {
      column.setFilterValue(updated);
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggleOpen}
        title="Filter column"
        className={`p-0.5 rounded transition-colors ${
          isActive
            ? 'bg-brand-bg text-brand-text opacity-100'
            : 'text-muted opacity-35 group-hover:opacity-100 hover:bg-white hover:text-ink'
        }`}
      >
        <Filter className="w-3 h-3" />
      </button>

      {open ? (
        <div
          ref={popRef}
          style={{ top: pos.top, left: pos.left }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-60 bg-white border border-border rounded-xl shadow-2xl p-2.5 text-xs font-normal normal-case tracking-normal text-body"
        >
          <div className="flex items-center gap-1.5 px-2 py-1 mb-2 rounded-lg border border-border bg-surface-subtle">
            <Search className="w-3.5 h-3.5 text-muted shrink-0" />
            <input
              autoFocus
              value={filterVal.text || ''}
              onChange={(e) => {
                const text = e.target.value;
                const updated: HeaderFilterValue = { ...filterVal, text };
                if (!text.trim() && (!updated.selected || updated.selected.length === 0)) {
                  column.setFilterValue(undefined);
                } else {
                  column.setFilterValue(updated);
                }
              }}
              placeholder="Search or filter..."
              className="w-full bg-transparent text-xs focus:outline-none text-ink"
            />
            {filterVal.text ? (
              <button
                type="button"
                onClick={() => {
                  const updated: HeaderFilterValue = { ...filterVal, text: '' };
                  if (!updated.selected || updated.selected.length === 0) {
                    column.setFilterValue(undefined);
                  } else {
                    column.setFilterValue(updated);
                  }
                }}
                className="text-muted hover:text-ink"
              >
                <X className="w-3 h-3" />
              </button>
            ) : null}
          </div>

          <div className="max-h-48 overflow-y-auto space-y-0.5">
            {uniqueEntries.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-muted">No matching values</div>
            ) : (
              uniqueEntries.map(([label, count]) => {
                const checked = Boolean(filterVal.selected?.includes(label));
                return (
                  <label
                    key={label}
                    className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-md hover:bg-surface-muted cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleValue(label)}
                        className="rounded border-border text-brand-solid focus:ring-brand shrink-0"
                      />
                      <span className="truncate text-ink">{label}</span>
                    </span>
                    <span className="text-[10px] text-muted shrink-0">{count}</span>
                  </label>
                );
              })
            )}
          </div>

          <div className="pt-2 mt-2 border-t border-border-subtle flex items-center justify-between">
            <button
              type="button"
              onClick={() => column.setFilterValue(undefined)}
              className="text-[11px] font-semibold text-brand-text hover:underline"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] font-semibold text-muted hover:text-ink"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

const SortableColumnItem: React.FC<{
  id: string;
  label: string;
  visible: boolean;
  onToggle: () => void;
}> = ({ id, label, visible, onToggle }) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg hover:bg-surface-muted text-xs"
    >
      <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
        <input
          type="checkbox"
          checked={visible}
          onChange={onToggle}
          className="rounded border-border text-brand-solid focus:ring-brand"
        />
        <span className="truncate font-medium text-ink">{label}</span>
      </label>
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="p-1 text-muted hover:text-ink cursor-grab active:cursor-grabbing"
        title="Drag to reorder"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

function DraggableTableHeader<T>({ header }: { header: Header<T, unknown> }) {
  const { attributes, isDragging, listeners, setNodeRef, transform } = useSortable({
    id: header.column.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: 'width transform 0.15s ease-in-out',
    opacity: isDragging ? 0.65 : 1,
    zIndex: isDragging ? 20 : undefined,
  };

  return (
    <th
      ref={setNodeRef}
      style={style}
      className={`py-2 px-2.5 text-[11px] font-bold uppercase tracking-wider text-muted whitespace-nowrap select-none bg-surface-muted ${
        isDragging ? 'bg-brand-bg' : ''
      }`}
    >
      <div className="inline-flex items-center gap-1 group">
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="p-0.5 -ml-1 rounded text-muted/40 group-hover:text-ink hover:bg-white cursor-grab active:cursor-grabbing"
          title="Drag column to reorder"
          onClick={(e) => e.stopPropagation()}
        >
          <GripVertical className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={header.column.getToggleSortingHandler()}
          className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
        >
          {flexRender(header.column.columnDef.header, header.getContext())}
          <ArrowUpDown className="w-2.5 h-2.5 opacity-40" />
        </button>
        {header.column.getCanFilter() ? <ColumnFilterPopover column={header.column} /> : null}
      </div>
    </th>
  );
}

interface DataTableProps<T> {
  screenKey: string;
  data: T[];
  columns: ColumnDef<T, any>[];
  onRowClick?: (row: T) => void;
  loading?: boolean;
  error?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  emptyMessage?: string;
  toolbarExtra?: React.ReactNode;
  columnFilters?: ColumnFiltersState;
  onColumnFiltersChange?: React.Dispatch<React.SetStateAction<ColumnFiltersState>>;
}

export function DataTable<T>({
  screenKey,
  data,
  columns,
  onRowClick,
  loading = false,
  error = false,
  errorMessage = 'Could not load records. The server may be restarting.',
  onRetry,
  emptyMessage = 'No records found.',
  toolbarExtra,
  columnFilters: controlledFilters,
  onColumnFiltersChange: setControlledFilters,
}: DataTableProps<T>) {
  const allIds = useMemo(
    () => columns.map((c, i) => String(c.id || (c as any).accessorKey || i)),
    [columns],
  );

  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(allIds);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [internalFilters, setInternalFilters] = useState<ColumnFiltersState>([]);
  const columnFilters = controlledFilters ?? internalFilters;
  const setColumnFilters = setControlledFilters ?? setInternalFilters;
  const [density, setDensity] = useState<Density>('compact');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [colsOpen, setColsOpen] = useState(false);
  const [colSearch, setColSearch] = useState('');
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  useEffect(() => {
    let active = true;
    api
      .get(`/view-prefs/${screenKey}`)
      .then((res) => {
        if (!active || !res.data) return;
        const p = res.data;
        if (p.column_order) {
          const saved = String(p.column_order).split(',').filter(Boolean);
          const merged = [
            ...saved.filter((id) => allIds.includes(id)),
            ...allIds.filter((id) => !saved.includes(id)),
          ];
          setColumnOrder(merged);
        }
        if (p.hidden_columns) {
          const vis: VisibilityState = {};
          String(p.hidden_columns)
            .split(',')
            .filter(Boolean)
            .forEach((id) => {
              vis[id] = false;
            });
          setColumnVisibility(vis);
        }
        if (p.density) setDensity(p.density);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPrefsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [screenKey, allIds.join(',')]);

  const persistPrefs = (
    nextOrder: string[],
    nextVis: VisibilityState,
    nextDensity: Density,
  ) => {
    if (!prefsLoaded) return;
    const hidden = Object.entries(nextVis)
      .filter(([, v]) => v === false)
      .map(([k]) => k)
      .join(',');
    api
      .put(`/view-prefs/${screenKey}`, {
        column_order: nextOrder.join(','),
        hidden_columns: hidden,
        density: nextDensity,
      })
      .catch(() => {});
  };

  const table = useReactTable({
    data,
    columns,
    defaultColumn: { filterFn: smartFilter },
    initialState: { pagination: { pageSize: 100 } },
    state: { columnOrder, columnVisibility, columnFilters, sorting },
    onColumnOrderChange: setColumnOrder,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnFiltersChange: setColumnFilters,
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = columnOrder.indexOf(String(active.id));
    const newIndex = columnOrder.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(columnOrder, oldIndex, newIndex);
    setColumnOrder(next);
    persistPrefs(next, columnVisibility, density);
  };

  const rowPad =
    density === 'compact'
      ? 'py-1.5 px-2.5 text-xs'
      : density === 'spacious'
        ? 'py-3 px-3 text-sm'
        : 'py-2 px-2.5 text-[13px]';

  return (
    <div className="bg-white border border-border-subtle rounded-xl shadow-[0_2px_10px_rgba(20,22,23,0.04)]">
      {/* Toolbar */}
      <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {toolbarExtra}
          {columnFilters.length > 0 ? (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand-bg text-brand-text text-[11px] font-semibold">
              <span>
                {table.getFilteredRowModel().rows.length} of {data.length} shown
              </span>
              <button
                type="button"
                onClick={() => setColumnFilters([])}
                className="underline hover:opacity-80"
              >
                Clear filters
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 relative">
          <select
            value={density}
            onChange={(e) => {
              const d = e.target.value as Density;
              setDensity(d);
              persistPrefs(columnOrder, columnVisibility, d);
            }}
            className="h-7 rounded-full border border-border bg-white px-2.5 text-[11px] font-medium text-body focus:outline-none focus:border-brand"
            title="Row density"
          >
            <option value="compact">Compact</option>
            <option value="comfortable">Comfortable</option>
            <option value="spacious">Spacious</option>
          </select>

          <button
            type="button"
            onClick={() => setColsOpen((v) => !v)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-border bg-white text-[11px] font-semibold text-body hover:bg-surface-muted"
          >
            <Columns3 className="w-3.5 h-3.5" />
            Edit Columns
          </button>

          {colsOpen ? (
            <div className="absolute right-0 top-9 z-30 w-64 bg-white border border-border rounded-xl shadow-xl p-2.5">
              <div className="flex items-center gap-1.5 px-2 py-1 mb-2 rounded-lg border border-border bg-surface-subtle">
                <Search className="w-3.5 h-3.5 text-muted" />
                <input
                  value={colSearch}
                  onChange={(e) => setColSearch(e.target.value)}
                  placeholder="Find column..."
                  className="w-full bg-transparent text-xs focus:outline-none"
                />
              </div>
              <div className="max-h-64 overflow-y-auto space-y-0.5">
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                  <SortableContext items={columnOrder} strategy={verticalListSortingStrategy}>
                    {columnOrder
                      .filter((id) => id.toLowerCase().includes(colSearch.toLowerCase()))
                      .map((id) => {
                        const col = table.getColumn(id);
                        if (!col) return null;
                        const headerLabel =
                          typeof col.columnDef.header === 'string'
                            ? col.columnDef.header
                            : id;
                        return (
                          <SortableColumnItem
                            key={id}
                            id={id}
                            label={headerLabel}
                            visible={col.getIsVisible()}
                            onToggle={() => {
                              const nextVis = {
                                ...columnVisibility,
                                [id]: !col.getIsVisible(),
                              };
                              setColumnVisibility(nextVis);
                              persistPrefs(columnOrder, nextVis, density);
                            }}
                          />
                        );
                      })}
                  </SortableContext>
                </DndContext>
              </div>
              <div className="pt-2 mt-2 border-t border-border-subtle flex justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setColumnOrder(allIds);
                    setColumnVisibility({});
                    persistPrefs(allIds, {}, density);
                  }}
                  className="text-xs font-semibold text-brand-text hover:underline"
                >
                  Reset default
                </button>
                <button
                  type="button"
                  onClick={() => setColsOpen(false)}
                  className="text-xs font-semibold text-muted hover:text-ink"
                >
                  Done
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Scrollable Table with Sticky Header + In-Screen Header Drag-and-Drop */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <div className="overflow-auto max-h-[calc(100vh-205px)]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-surface-muted border-b border-border-subtle shadow-[0_1px_0_0_var(--ef-border-subtle)]">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  <SortableContext items={columnOrder} strategy={horizontalListSortingStrategy}>
                    {hg.headers.map((header) => (
                      <DraggableTableHeader key={header.id} header={header} />
                    ))}
                  </SortableContext>
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {loading ? (
                Array.from({ length: 8 }).map((_, rIdx) => (
                  <tr key={`sk-row-${rIdx}`} aria-hidden="true">
                    {table.getVisibleLeafColumns().map((col, cIdx) => (
                      <td key={`sk-cell-${rIdx}-${col.id}`} className="px-2.5 py-2.5">
                        <div
                          className={`h-3.5 ef-skeleton rounded ${
                            cIdx === 0
                              ? 'w-32'
                              : (rIdx + cIdx) % 3 === 0
                                ? 'w-20'
                                : (rIdx + cIdx) % 2 === 0
                                  ? 'w-14'
                                  : 'w-24'
                          }`}
                        />
                      </td>
                    ))}
                  </tr>
                ))
              ) : table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={table.getVisibleLeafColumns().length}
                    className="py-10 text-center text-xs text-muted"
                  >
                    {error ? (
                      <div className="inline-flex flex-col items-center gap-2">
                        <span className="font-semibold text-[#B42318]">{errorMessage}</span>
                        {onRetry ? (
                          <button
                            type="button"
                            onClick={onRetry}
                            className="px-3 py-1 rounded-full bg-surface-subtle border border-border text-ink font-semibold hover:bg-surface-muted"
                          >
                            Retry
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      emptyMessage
                    )}
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => onRowClick?.(row.original)}
                    className={`transition-colors ${
                      onRowClick ? 'cursor-pointer hover:bg-brand/5' : ''
                    }`}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className={`${rowPad} text-body whitespace-nowrap`}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </DndContext>

      {table.getFilteredRowModel().rows.length > 0 ? (
        <div className="px-3 py-2 border-t border-border-subtle flex items-center justify-between gap-2 flex-wrap text-xs text-muted">
          <div>
            {(() => {
              const total = table.getFilteredRowModel().rows.length;
              const { pageIndex, pageSize } = table.getState().pagination;
              const start = pageIndex * pageSize + 1;
              const end = Math.min((pageIndex + 1) * pageSize, total);
              return (
                <span>
                  Showing <strong className="text-ink">{start}–{end}</strong> of{' '}
                  <strong className="text-ink">{total}</strong>
                  {total !== data.length ? ` (filtered from ${data.length})` : ''}
                </span>
              );
            })()}
          </div>
          <div className="flex items-center gap-2">
            <select
              value={table.getState().pagination.pageSize}
              onChange={(e) => table.setPageSize(Number(e.target.value))}
              className="h-7 rounded-lg border border-border bg-white px-2 text-xs text-ink"
            >
              {[50, 100, 250, 5000].map((sz) => (
                <option key={sz} value={sz}>
                  {sz === 5000 ? 'Show All' : `${sz} / page`}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className="px-2.5 h-7 rounded-lg border border-border bg-white text-ink font-semibold disabled:opacity-40 hover:bg-surface-muted"
            >
              Prev
            </button>
            <span>
              Page <strong className="text-ink">{table.getState().pagination.pageIndex + 1}</strong> of{' '}
              <strong className="text-ink">{table.getPageCount()}</strong>
            </span>
            <button
              type="button"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className="px-2.5 h-7 rounded-lg border border-border bg-white text-ink font-semibold disabled:opacity-40 hover:bg-surface-muted"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
