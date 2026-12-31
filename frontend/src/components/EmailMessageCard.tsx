import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, MoreHorizontal, Paperclip, Pin } from 'lucide-react';
import api from '@/lib/api';
import { StatusChip } from '@/components/ui';
import { formatDateTime } from '@/lib/date';
import { getInitials, splitQuotedReply } from '@/lib/emailFormat';

interface EmailMessageCardProps {
  message: any;
  expanded: boolean;
  onToggleExpand: () => void;
  onTogglePin: () => void | Promise<void>;
  compact?: boolean;
}

export const EmailMessageCard: React.FC<EmailMessageCardProps> = ({
  message: m,
  expanded,
  onToggleExpand,
  onTogglePin,
  compact = false,
}) => {
  const [showQuoted, setShowQuoted] = useState(false);

  const isInbound = m.direction === 'INBOUND';
  const senderLabel = isInbound
    ? m.contact_name || m.from_email || 'Customer'
    : m.rep_name || m.from_email || 'Earthfoam';

  const { mainText, quotedText } = useMemo(
    () => splitQuotedReply(m.body_text || m.snippet || ''),
    [m.body_text, m.snippet],
  );

  const previewLine = useMemo(() => {
    const base = mainText || m.snippet || '';
    return base.replace(/\s+/g, ' ').trim();
  }, [mainText, m.snippet]);

  const attCount = m.attachments?.length || (m.has_attachments ? 1 : 0);

  return (
    <div
      className={`rounded-xl border transition-colors ${
        m.is_pinned
          ? 'border-[#F59E0B] bg-[#FFFBEB]/45'
          : isInbound
            ? 'border-border-subtle bg-white'
            : 'border-border-subtle bg-[#FCFAF8]'
      }`}
    >
      {/* Message Header (click to expand/collapse) */}
      <div
        role="button"
        tabIndex={0}
        onClick={onToggleExpand}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleExpand();
          }
        }}
        className={`flex items-start justify-between gap-2 cursor-pointer select-none ${
          compact ? 'p-2.5' : 'px-3.5 py-2.5'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0 mt-0.5 ${
              isInbound
                ? 'bg-[#E0F2FE] text-[#075985]'
                : 'bg-[#FCE6DC] text-[#9A3D1C]'
            }`}
          >
            {getInitials(senderLabel)}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-extrabold text-ink truncate">{senderLabel}</span>
              <StatusChip
                label={isInbound ? 'Customer' : 'Earthfoam'}
                tone={isInbound ? 'info' : 'brand'}
              />
              {m.rep_name && isInbound ? (
                <span className="text-[10px] font-semibold text-muted">
                  via {m.rep_name}
                </span>
              ) : null}
              {attCount > 0 && !expanded ? (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-muted">
                  <Paperclip className="w-3 h-3" />
                  {attCount}
                </span>
              ) : null}
            </div>

            {!expanded ? (
              <div className="text-[11px] text-muted truncate mt-0.5">
                {previewLine || '(no content)'}
              </div>
            ) : (
              <div className="text-[11px] text-muted mt-0.5 space-y-0.5">
                <div className="truncate">
                  From: {m.from_email}
                  {m.to_emails ? ` · To: ${m.to_emails}` : ''}
                </div>
                {m.cc_emails ? <div className="truncate">CC: {m.cc_emails}</div> : null}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          <span className="text-[10px] text-muted whitespace-nowrap">
            {formatDateTime(m.sent_at)}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void onTogglePin();
            }}
            className={`p-1 rounded-full hover:bg-surface-muted ${
              m.is_pinned ? 'text-[#D97706]' : 'text-muted hover:text-ink'
            }`}
            title={m.is_pinned ? 'Unpin key email' : 'Pin key email'}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-muted" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-muted" />
          )}
        </div>
      </div>

      {/* Expanded Body */}
      {expanded ? (
        <div
          className={`border-t border-border-subtle space-y-2 ${
            compact ? 'px-3 py-2.5 pl-12' : 'px-4 py-3 pl-[52px]'
          }`}
        >
          <pre className="whitespace-pre-wrap font-sans text-xs text-body leading-relaxed">
            {mainText || m.snippet || '(no body)'}
          </pre>

          {quotedText ? (
            <div>
              <button
                type="button"
                onClick={() => setShowQuoted((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-muted border border-border-subtle text-[10px] font-bold text-muted hover:text-ink"
                title={showQuoted ? 'Hide quoted history' : 'Show quoted history'}
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
                {showQuoted ? 'Hide quoted text' : 'Show quoted text'}
              </button>
              {showQuoted ? (
                <pre className="mt-2 pl-2.5 border-l-2 border-border whitespace-pre-wrap font-sans text-[11px] text-muted leading-relaxed">
                  {quotedText}
                </pre>
              ) : null}
            </div>
          ) : null}

          {m.attachments?.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border-subtle">
              {m.attachments.map((att: any) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      const res = await api.get(
                        `/companies/emails/attachments/${att.id}/url`,
                      );
                      if (res.data?.url) window.open(res.data.url, '_blank');
                    } catch (err: any) {
                      window.alert(
                        err?.response?.data?.message ||
                          'Attachment file is not stored in S3.',
                      );
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                    att.s3_key
                      ? 'bg-brand-bg/60 border-brand/40 text-brand-text hover:bg-brand-bg cursor-pointer'
                      : 'bg-surface-muted border-border-subtle text-muted cursor-default'
                  }`}
                  title={att.s3_key ? 'Open attachment' : 'Metadata only'}
                >
                  <Paperclip className="w-3 h-3" />
                  {att.filename}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
