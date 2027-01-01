import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, ShieldAlert, X } from 'lucide-react';
import type { CrmAlertPayload } from '@/lib/api';

interface ToastItem extends CrmAlertPayload {
  id: number;
}

export const GlobalAlertToaster: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const recentRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const onAlert = (e: Event) => {
      const detail = (e as CustomEvent<CrmAlertPayload>).detail;
      if (!detail?.message) return;

      const dedupeKey = `${detail.tone}:${detail.title}:${detail.message}`;
      const now = Date.now();
      const prevTs = recentRef.current.get(dedupeKey) || 0;
      if (now - prevTs < 2500) return;
      recentRef.current.set(dedupeKey, now);

      const id = now + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { ...detail, id }]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    };

    window.addEventListener('crm:alert', onAlert);
    return () => window.removeEventListener('crm:alert', onAlert);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((t) => {
        const isAccess = t.tone === 'access';
        const isError = t.tone === 'error';
        const boxCls = isError
          ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          : isAccess
            ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
            : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]';
        const Icon = isError ? AlertTriangle : isAccess ? ShieldAlert : AlertCircle;

        return (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-xl border shadow-lg px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${boxCls}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-extrabold leading-tight">{t.title}</div>
              <div className="leading-snug opacity-95">{t.message}</div>
              {isAccess ? (
                <div className="text-[11px] opacity-80 pt-0.5">
                  Contact your Admin if you need access.
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="p-0.5 rounded hover:bg-black/5 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
