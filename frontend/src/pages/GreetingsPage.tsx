import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  Check,
  Copy,
  Gift,
  Mail,
  Send,
  Users,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { canAccess } from '@/lib/permissions';
import { Button, Card, Modal, StatusChip } from '@/components/ui';
import { GreetingCardStudio } from '@/components/GreetingCardStudio';
import { GreetingTextChat } from '@/components/GreetingTextChat';
import { BccBatchPanel } from '@/components/BccBatchPanel';
import { formatDate } from '@/lib/date';

function htmlToPlainText(html: string): string {
  const el = document.createElement('div');
  el.innerHTML = html || '';
  return (el.innerText || el.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export const GreetingsPage: React.FC = () => {
  const { division, user } = useAuth();
  const canFullCampaigns = canAccess(user, 'campaigns', 'FULL');
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();

  const [eventTitle, setEventTitle] = useState(() => searchParams.get('event') || '');
  const [country, setCountry] = useState(() => searchParams.get('country') || '');
  const [subject, setSubject] = useState(() => searchParams.get('subject') || '');
  const [bodyHtml, setBodyHtml] = useState('');

  const [copiedSubject, setCopiedSubject] = useState(false);
  const [copiedBody, setCopiedBody] = useState(false);
  const [copiedBcc, setCopiedBcc] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [confirmLogOpen, setConfirmLogOpen] = useState(false);
  const [logging, setLogging] = useState(false);
  const [logMsg, setLogMsg] = useState('');

  const { data: eventsData } = useQuery({
    queryKey: ['greetings-upcoming-events', division],
    queryFn: async () => {
      const p = new URLSearchParams({ days: '60' });
      if (division) p.set('division', String(division));
      return (await api.get(`/events?${p.toString()}`)).data;
    },
  });

  const upcomingEvents: any[] = (eventsData?.events || []).slice(0, 12);

  const { data: preview, isLoading: loadingRecipients } = useQuery({
    queryKey: ['greetings-recipients', division, country],
    queryFn: async () =>
      (
        await api.post('/campaigns/preview', {
          division,
          country,
          contactScope: 'PRIMARY',
        })
      ).data,
  });

  const recipients: any[] = preview?.recipients || [];
  const recipientEmails = useMemo(
    () => recipients.map((r: any) => String(r.email || '').trim()).filter(Boolean),
    [recipients],
  );

  const handleSelectEvent = (ev: any) => {
    setEventTitle(ev.title || '');
    const cList: string[] = Array.isArray(ev?.countries) && ev.countries.length > 0
      ? ev.countries
      : String(ev?.country || '').split(',').map((s) => s.trim()).filter(Boolean);
    const nonGlobal = cList.filter((c) => c && c !== 'GLOBAL');
    setCountry(nonGlobal.join(','));
    if (ev.suggested_subject) setSubject(ev.suggested_subject);
  };

  const handleCopySubject = async () => {
    if (!subject.trim()) return;
    await navigator.clipboard.writeText(subject.trim());
    setCopiedSubject(true);
    setTimeout(() => setCopiedSubject(false), 2000);
  };

  const handleCopyBody = async () => {
    const plain = htmlToPlainText(bodyHtml);
    if (!plain) return;
    await navigator.clipboard.writeText(plain);
    setCopiedBody(true);
    setTimeout(() => setCopiedBody(false), 2000);
  };

  const handleLogSend = async () => {
    if (!subject.trim() || recipientEmails.length === 0) return;
    setLogging(true);
    setLogMsg('');
    try {
      const res = await api.post('/campaigns/send', {
        division,
        country,
        contactScope: 'PRIMARY',
        name: subject.trim(),
        subject: subject.trim(),
        body_html: bodyHtml || `<p>${subject.trim()}</p>`,
      });
      setLogMsg(
        `Logged manual BCC greeting #${res.data.id} for ${res.data.sent_count} recipient(s) in CRM history.`,
      );
      setConfirmLogOpen(false);
      qc.invalidateQueries({ queryKey: ['campaign-history'] });
    } finally {
      setLogging(false);
    }
  };

  const plainBody = useMemo(() => htmlToPlainText(bodyHtml), [bodyHtml]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-lg font-extrabold text-ink flex items-center gap-2">
            <Gift className="w-5 h-5 text-brand-text" />
            Seasonal Greetings Studio
          </h1>
          <p className="text-xs text-muted">
            Reuse saved $0 holiday cards first, draft your greeting message, then copy BCC batches to send from your mailbox.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusChip
            label={
              loadingRecipients
                ? 'Loading recipients...'
                : `${recipientEmails.length} eligible recipient(s)`
            }
            tone={recipientEmails.length > 0 ? 'brand' : 'neutral'}
          />
        </div>
      </div>

      {/* Step 1: Occasion & Country Picker */}
      <Card bodyClassName="p-3 space-y-2.5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-5">
            <label className="text-[11px] font-bold uppercase text-muted block mb-1">
              1. Occasion / Holiday
            </label>
            <input
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="e.g. Sinhala & Tamil New Year, Eid, Christmas"
              className="w-full h-9 rounded-lg border border-border px-3 text-xs font-semibold bg-white focus:outline-none focus:border-brand"
            />
          </div>
          <div className="md:col-span-4">
            <label className="text-[11px] font-bold uppercase text-muted block mb-1">
              Target Country (optional, blank = all)
            </label>
            <input
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="e.g. United States, Germany"
              className="w-full h-9 rounded-lg border border-border px-3 text-xs bg-white focus:outline-none focus:border-brand"
            />
          </div>
          <div className="md:col-span-3 flex items-center gap-2 text-xs text-muted">
            <Users className="w-4 h-4 shrink-0 text-brand-text" />
            <span>
              Matching <strong className="text-ink">{recipientEmails.length}</strong> primary contact(s)
            </span>
          </div>
        </div>

        {upcomingEvents.length > 0 ? (
          <div className="flex items-center gap-1.5 flex-wrap pt-1">
            <span className="text-[11px] font-semibold text-muted inline-flex items-center gap-1 mr-1">
              <CalendarDays className="w-3.5 h-3.5" />
              Upcoming:
            </span>
            {upcomingEvents.map((ev: any) => {
              const active = eventTitle.toLowerCase() === String(ev.title || '').toLowerCase();
              return (
                <button
                  key={ev.event_key}
                  type="button"
                  onClick={() => handleSelectEvent(ev)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                    active
                      ? 'bg-brand-solid text-white border-brand-solid'
                      : 'bg-surface-subtle text-body border-border-subtle hover:border-brand'
                  }`}
                >
                  {ev.title} ({formatDate(ev.event_date)})
                </button>
              );
            })}
          </div>
        ) : null}
      </Card>

      {/* Step 2 & 3: Library-first Greeting Card + Greeting Text Chat side-by-side */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
        <div className="xl:col-span-7">
          <Card
            title="2. Greeting Card (Saved Library First)"
            subtitle="Browse $0 saved cards first, or switch to AI Studio if you need a brand-new design"
          >
            <div className="h-[540px] flex flex-col">
              <GreetingCardStudio
                initialTab="gallery"
                eventTitle={eventTitle}
                country={country}
                onAttachFile={() => setImageReady(true)}
              />
            </div>
          </Card>
        </div>

        <div className="xl:col-span-5">
          <Card
            title="3. Greeting Message"
            subtitle="Draft & refine with {{first_name}} and {{company_name}} tags"
          >
            <div className="h-[540px] flex flex-col">
              <GreetingTextChat
                initialEvent={eventTitle}
                country={country}
                onApplyToEmail={(subj, html) => {
                  if (subj) setSubject(subj);
                  if (html) setBodyHtml(html);
                }}
              />
            </div>
          </Card>
        </div>
      </div>

      {/* Step 4: Copy & Send Checklist + Batched BCC */}
      <Card
        title="4. Copy & Send from Your Mailbox"
        subtitle="Copy in batches of 50 to avoid spam throttling, then log the send in CRM"
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-bold text-ink">Subject</label>
                <button
                  type="button"
                  onClick={handleCopySubject}
                  disabled={!subject.trim()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text hover:underline disabled:opacity-40"
                >
                  {copiedSubject ? <Check className="w-3 h-3 text-[#067647]" /> : <Copy className="w-3 h-3" />}
                  {copiedSubject ? 'Copied Subject' : 'Copy Subject'}
                </button>
              </div>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject line..."
                className="w-full h-9 rounded-lg border border-border px-3 text-xs bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-bold text-ink">Message Body</label>
                <button
                  type="button"
                  onClick={handleCopyBody}
                  disabled={!plainBody}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text hover:underline disabled:opacity-40"
                >
                  {copiedBody ? <Check className="w-3 h-3 text-[#067647]" /> : <Copy className="w-3 h-3" />}
                  {copiedBody ? 'Copied Body' : 'Copy Body'}
                </button>
              </div>
              <textarea
                rows={3}
                value={plainBody}
                onChange={(e) =>
                  setBodyHtml(
                    e.target.value
                      .split(/\n{2,}/)
                      .map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`)
                      .join(''),
                  )
                }
                placeholder="Apply from AI Greeting Message above or type your greeting..."
                className="w-full rounded-lg border border-border p-2.5 text-xs bg-white"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-surface-subtle border border-border-subtle space-y-2">
            <div className="font-bold text-ink flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-brand-text" />
              BCC Recipients ({recipientEmails.length})
            </div>
            <BccBatchPanel
              emails={recipientEmails}
              batchSize={50}
              onCopied={() => setCopiedBcc(true)}
            />
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusChip label={`Subject ${copiedSubject ? '✓' : '○'}`} tone={copiedSubject ? 'success' : 'neutral'} />
              <StatusChip label={`Body ${copiedBody ? '✓' : '○'}`} tone={copiedBody ? 'success' : 'neutral'} />
              <StatusChip label={`BCC ${copiedBcc ? '✓' : '○'}`} tone={copiedBcc ? 'success' : 'neutral'} />
              <StatusChip label={`Card ${imageReady ? '✓' : '○'}`} tone={imageReady ? 'success' : 'neutral'} />
            </div>

            {canFullCampaigns ? (
              <Button
                variant="primary"
                size="sm"
                loading={logging}
                disabled={!subject.trim() || recipientEmails.length === 0}
                onClick={() => setConfirmLogOpen(true)}
              >
                <Send className="w-3.5 h-3.5" />
                Log Manual BCC Send ({recipientEmails.length})
              </Button>
            ) : null}
          </div>

          {logMsg ? (
            <div className="p-2.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] font-semibold">
              {logMsg}
            </div>
          ) : null}
        </div>
      </Card>

      <Modal
        open={confirmLogOpen}
        onClose={() => setConfirmLogOpen(false)}
        title="Log Manual BCC Greeting?"
        subtitle={`Records this greeting for ${recipientEmails.length} customer(s) in CRM history. Remember to send the email from your own mailbox.`}
        maxWidth="sm"
        footer={
          <>
            <Button variant="outlined" size="sm" onClick={() => setConfirmLogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" loading={logging} onClick={handleLogSend}>
              Confirm Log
            </Button>
          </>
        }
      >
        <div className="text-xs text-body">
          Subject: <strong className="text-ink">{subject}</strong>
        </div>
      </Modal>
    </div>
  );
};
