import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  MoreHorizontal,
  Paperclip,
  Pin,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, Modal, StatusChip } from '@/components/ui';
import { formatDateTime } from '@/lib/date';
import { getInitials, parseRecipientSummary, splitQuotedReply } from '@/lib/emailFormat';

interface EmailMessageCardProps {
  message: any;
  expanded: boolean;
  onToggleExpand: () => void;
  onTogglePin: () => void | Promise<void>;
  canTogglePrivacy?: boolean;
  onTogglePrivacy?: () => void | Promise<void>;
  compact?: boolean;
}

export const EmailMessageCard: React.FC<EmailMessageCardProps> = ({
  message: m,
  expanded,
  onToggleExpand,
  onTogglePin,
  canTogglePrivacy = false,
  onTogglePrivacy,
  compact = false,
}) => {
  const [showQuoted, setShowQuoted] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [previewAtt, setPreviewAtt] = useState<{
    filename: string;
    url: string;
    kind: 'image' | 'pdf';
  } | null>(null);

  const isInbound = m.direction === 'INBOUND';
  const senderLabel = isInbound
    ? m.contact_name || m.from_email || 'Customer'
    : m.rep_name || m.from_email || 'Earthfoam';

  const recipientSummary = useMemo(
    () => parseRecipientSummary(m.to_emails, m.cc_emails),
    [m.to_emails, m.cc_emails],
  );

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
        m.is_private
          ? 'border-dashed border-[#D97706]/70 bg-[#FEF3C7]/25'
          : m.is_pinned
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
              {m.is_private ? (
                <StatusChip label="Hidden from reps" tone="warning" />
              ) : null}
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
              <div className="text-[11px] text-muted mt-0.5 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="truncate">
                    {recipientSummary.primary
                      ? `To: ${recipientSummary.primary}${
                          recipientSummary.extraCount > 0
                            ? ` +${recipientSummary.extraCount}`
                            : ''
                        }`
                      : `From: ${m.from_email || 'Unknown'}`}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowDetails((v) => !v);
                    }}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-surface-muted hover:bg-border/60 text-[10px] font-semibold text-body"
                  >
                    {showDetails ? 'Hide details' : 'Details'}
                    <ChevronDown
                      className={`w-2.5 h-2.5 transition-transform ${
                        showDetails ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>
                {showDetails ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-1 rounded-lg bg-surface-subtle border border-border-subtle p-2 text-[11px] text-body space-y-0.5 select-text cursor-text"
                  >
                    <div>
                      <span className="font-semibold text-muted">From: </span>
                      {m.from_email || '—'}
                    </div>
                    {recipientSummary.allTo.length > 0 ? (
                      <div>
                        <span className="font-semibold text-muted">To: </span>
                        {recipientSummary.allTo.join(', ')}
                      </div>
                    ) : null}
                    {recipientSummary.allCc.length > 0 ? (
                      <div>
                        <span className="font-semibold text-muted">Cc: </span>
                        {recipientSummary.allCc.join(', ')}
                      </div>
                    ) : null}
                    <div>
                      <span className="font-semibold text-muted">Date: </span>
                      {formatDateTime(m.sent_at)}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          <span className="text-[10px] text-muted whitespace-nowrap">
            {formatDateTime(m.sent_at)}
          </span>
          {canTogglePrivacy && onTogglePrivacy ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onTogglePrivacy();
              }}
              className={`p-1 rounded-full hover:bg-surface-muted ${
                m.is_private ? 'text-[#B45309]' : 'text-muted hover:text-ink'
              }`}
              title={m.is_private ? 'Unhide email for team' : 'Hide email from reps'}
            >
              {m.is_private ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
          ) : null}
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
          <pre className="max-w-[760px] whitespace-pre-wrap font-sans text-[13px] text-body leading-6">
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
                      const url = res.data?.url;
                      if (!url) return;
                      const fname = String(att.filename || 'attachment');
                      if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(fname)) {
                        setPreviewAtt({ filename: fname, url, kind: 'image' });
                      } else if (/\.pdf$/i.test(fname)) {
                        setPreviewAtt({ filename: fname, url, kind: 'pdf' });
                      } else {
                        window.open(url, '_blank');
                      }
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

      <Modal
        open={Boolean(previewAtt)}
        onClose={() => setPreviewAtt(null)}
        title={previewAtt?.filename || 'Attachment Preview'}
        maxWidth="xl"
        footer={
          previewAtt ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="outlined" size="sm" onClick={() => setPreviewAtt(null)}>
                Close
              </Button>
              <a
                href={previewAtt.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-brand-solid text-white text-xs font-semibold hover:bg-brand-hover"
              >
                <Download className="w-3.5 h-3.5" />
                Open / Download
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          ) : undefined
        }
      >
        {previewAtt?.kind === 'image' ? (
          <img
            src={previewAtt.url}
            alt={previewAtt.filename}
            className="max-h-[70vh] mx-auto rounded-lg border border-border-subtle object-contain"
          />
        ) : previewAtt?.kind === 'pdf' ? (
          <iframe
            src={previewAtt.url}
            title={previewAtt.filename}
            className="w-full h-[70vh] rounded-lg border border-border-subtle bg-surface-subtle"
          />
        ) : null}
      </Modal>
    </div>
  );
};
