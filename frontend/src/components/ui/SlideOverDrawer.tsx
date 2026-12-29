import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

export const SlideOverDrawer: React.FC<SlideOverDrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="fixed inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <aside className="relative z-50 w-full md:w-[680px] lg:w-[780px] bg-white h-full shadow-2xl border-l border-border-subtle flex flex-col">
        <div className="px-5 py-4 border-b border-border-subtle flex items-start justify-between gap-3 bg-surface-subtle">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-ink truncate">{title}</h2>
            {subtitle ? <p className="text-xs text-muted mt-0.5 truncate">{subtitle}</p> : null}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted hover:bg-surface-muted hover:text-ink"
              title="Close (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
};
