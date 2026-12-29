import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface SearchSelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
}

export const SearchSelect: React.FC<SearchSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select...',
  clearable = true,
  size = 'md',
  disabled = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState({ top: 0, left: 0, width: 220 });
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value],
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
        width: Math.max(rect.width, 220),
      });
    };
    updatePosition();

    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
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

  const hClass = size === 'sm' ? 'h-7 rounded-full px-2.5 text-xs' : 'h-8 rounded-lg px-2.5 text-xs';

  return (
    <div ref={triggerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={`w-full ${hClass} border border-border bg-white flex items-center justify-between gap-1.5 text-left transition-colors hover:border-brand/60 focus:outline-none focus:border-brand disabled:opacity-50 ${
          open ? 'border-brand ring-2 ring-brand/20' : ''
        }`}
      >
        <span className={`truncate flex-1 ${selected ? 'text-ink font-medium' : 'text-muted'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <span className="flex items-center gap-0.5 shrink-0">
          {clearable && value ? (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded-full text-muted hover:bg-surface-muted hover:text-ink"
              title="Clear selection"
            >
              <X className="w-3 h-3" />
            </span>
          ) : null}
          <ChevronDown className="w-3.5 h-3.5 text-muted" />
        </span>
      </button>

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
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="p-0.5 text-muted hover:text-ink"
                  >
                    <X className="w-3 h-3" />
                  </button>
                ) : null}
              </div>
              <div className="max-h-56 overflow-y-auto p-1">
                {clearable && value ? (
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-muted hover:bg-surface-muted flex items-center justify-between"
                  >
                    <span>Clear ({placeholder})</span>
                    <X className="w-3 h-3" />
                  </button>
                ) : null}
                {filtered.length === 0 ? (
                  <div className="py-4 text-center text-xs text-muted">No matches</div>
                ) : (
                  filtered.map((opt) => {
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          onChange(opt.value);
                          setOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-brand-bg text-brand-text font-semibold'
                            : 'text-body hover:bg-surface-muted'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate">{opt.label}</div>
                          {opt.sublabel ? (
                            <div className="text-[10px] text-muted truncate">{opt.sublabel}</div>
                          ) : null}
                        </div>
                        {isSelected ? <Check className="w-3.5 h-3.5 shrink-0" /> : null}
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
