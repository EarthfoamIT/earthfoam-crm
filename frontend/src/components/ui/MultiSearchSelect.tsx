import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { SelectOption } from './SearchSelect';

interface MultiSearchSelectProps {
  options: SelectOption[];
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export const MultiSearchSelect: React.FC<MultiSearchSelectProps> = ({
  options,
  values,
  onChange,
  placeholder = 'Select one or more...',
  disabled = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState({ top: 0, left: 0, width: 260 });
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedSet = useMemo(() => new Set(values), [values]);
  const selectedOptions = useMemo(
    () => options.filter((o) => selectedSet.has(o.value)),
    [options, selectedSet],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      setPos({
        top: rect.bottom + 4,
        left: rect.left,
        width: Math.max(rect.width, 260),
      });
    };
    updatePosition();

    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  const toggleValue = (val: string) => {
    if (selectedSet.has(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  return (
    <div ref={triggerRef} className={`relative ${className}`}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`min-h-[34px] w-full rounded-lg border border-border bg-white px-2 py-1 flex items-center justify-between gap-1.5 cursor-pointer transition-colors hover:border-brand/60 ${
          open ? 'border-brand ring-2 ring-brand/20' : ''
        } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
      >
        <div className="flex items-center gap-1 flex-wrap flex-1 min-w-0">
          {selectedOptions.length === 0 ? (
            <span className="text-xs text-muted px-0.5">{placeholder}</span>
          ) : (
            selectedOptions.map((opt) => (
              <span
                key={opt.value}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-bg text-brand-text text-[11px] font-semibold"
              >
                <span className="truncate max-w-[140px]">{opt.label}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleValue(opt.value);
                  }}
                  className="hover:text-ink"
                  title="Remove"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {values.length > 0 ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              className="p-0.5 rounded-full text-muted hover:bg-surface-muted hover:text-ink"
              title="Clear all"
            >
              <X className="w-3 h-3" />
            </button>
          ) : null}
          <ChevronDown className="w-3.5 h-3.5 text-muted" />
        </div>
      </div>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              style={{ top: pos.top, left: pos.left, width: pos.width }}
              className="fixed z-[100] bg-white border border-border rounded-xl shadow-xl overflow-hidden"
            >
              <div className="p-1.5 border-b border-border-subtle bg-surface-subtle flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-muted shrink-0" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search..."
                  className="w-full bg-transparent text-xs focus:outline-none"
                />
                {values.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onChange([])}
                    className="text-[10px] font-bold text-brand-text hover:underline shrink-0"
                  >
                    Clear all
                  </button>
                ) : null}
              </div>
              <div className="max-h-56 overflow-y-auto p-1">
                {filtered.length === 0 ? (
                  <div className="py-4 text-center text-xs text-muted">No matches</div>
                ) : (
                  filtered.map((opt) => {
                    const checked = selectedSet.has(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => toggleValue(opt.value)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 ${
                          checked
                            ? 'bg-brand-bg/70 text-brand-text font-semibold'
                            : 'text-body hover:bg-surface-muted'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate">{opt.label}</div>
                          {opt.sublabel ? (
                            <div className="text-[10px] text-muted truncate">{opt.sublabel}</div>
                          ) : null}
                        </div>
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-brand-solid border-brand-solid text-white'
                              : 'border-border bg-white'
                          }`}
                        >
                          {checked ? <Check className="w-3 h-3" /> : null}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
};
