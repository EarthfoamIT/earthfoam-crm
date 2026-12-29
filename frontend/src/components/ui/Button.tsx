import React from 'react';

type Variant = 'primary' | 'tonal' | 'outlined' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    'bg-brand-solid text-white hover:bg-brand-hover shadow-sm disabled:opacity-50',
  tonal:
    'bg-brand-bg text-brand-text border border-brand/30 hover:bg-brand-solid hover:text-white disabled:opacity-50',
  outlined:
    'bg-white text-body border border-border hover:bg-surface-muted disabled:opacity-50',
  ghost:
    'bg-transparent text-body hover:bg-surface-muted disabled:opacity-50',
  danger:
    'bg-[#D92D20] text-white hover:bg-[#B42318] disabled:opacity-50',
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs rounded-full',
  md: 'h-9 px-4 text-sm rounded-full',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'outlined',
  size = 'md',
  loading = false,
  className = '',
  children,
  disabled,
  ...rest
}) => (
  <button
    disabled={disabled || loading}
    className={`inline-flex items-center justify-center gap-1.5 font-semibold transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    {...rest}
  >
    {loading ? (
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
    ) : null}
    {children}
  </button>
);
