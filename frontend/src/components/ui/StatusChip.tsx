import React from 'react';

export type StatusTone = 'success' | 'brand' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_CLASSES: Record<StatusTone, string> = {
  success: 'bg-[#DCFCE7] text-[#166534]',
  brand: 'bg-brand-bg text-brand-text',
  warning: 'bg-[#FEF3C7] text-[#92400E]',
  danger: 'bg-[#FDE8E7] text-[#B42318]',
  info: 'bg-[#E0F2FE] text-[#075985]',
  neutral: 'bg-surface-muted text-muted border border-border-subtle',
};

export const StatusChip: React.FC<{
  label: string;
  tone?: StatusTone;
  className?: string;
}> = ({ label, tone = 'neutral', className = '' }) => (
  <span
    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
  >
    {label}
  </span>
);

export function customerTypeTone(type?: string): StatusTone {
  switch (type) {
    case 'CURRENT':
      return 'success';
    case 'SAMPLE':
      return 'info';
    case 'POTENTIAL':
      return 'brand';
    case 'INACTIVE':
      return 'warning';
    case 'CLOSED':
      return 'danger';
    default:
      return 'neutral';
  }
}
