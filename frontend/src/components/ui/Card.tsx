import React from 'react';

interface CardProps {
  title?: string;
  subtitle?: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  headerAction,
  children,
  className = '',
  bodyClassName = 'p-3.5',
}) => (
  <div
    className={`bg-white border border-border-subtle rounded-xl shadow-[0_2px_10px_rgba(20,22,23,0.04)] overflow-hidden ${className}`}
  >
    {title || headerAction ? (
      <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-center justify-between gap-2 flex-wrap">
        <div>
          {title ? <h3 className="text-sm font-bold text-ink">{title}</h3> : null}
          {subtitle ? <p className="text-[11px] text-muted mt-0.5">{subtitle}</p> : null}
        </div>
        {headerAction ? <div className="flex items-center gap-2 flex-wrap">{headerAction}</div> : null}
      </div>
    ) : null}
    <div className={bodyClassName}>{children}</div>
  </div>
);
