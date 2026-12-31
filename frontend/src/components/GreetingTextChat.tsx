import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, Skeleton } from '@/components/ui';

interface GreetingTextChatProps {
  initialEvent: string;
  country?: string;
  customerType?: string;
  autoStart?: boolean;
  onApplyToEmail: (subject: string, bodyHtml: string) => void;
}

interface TextChatMsg {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  subject?: string;
  bodyText?: string;
  bodyHtml?: string;
}

export const GreetingTextChat: React.FC<GreetingTextChatProps> = ({
  initialEvent,
  country,
  customerType,
  autoStart = false,
  onApplyToEmail,
}) => {
  const [eventTitle, setEventTitle] = useState(initialEvent || '');
  const [tone, setTone] = useState<'warm' | 'formal' | 'short'>('warm');
  const [messages, setMessages] = useState<TextChatMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const autoStartedRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialEvent && !eventTitle) {
      setEventTitle(initialEvent);
    }
  }, [initialEvent]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const latestAssistant = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.bodyText);

  const sendToAi = async (refinement?: string) => {
    const refineText = String(refinement || '').trim();
    const occasion = eventTitle.trim() || 'Holiday Greetings';
    if (!occasion && !refineText) return;

    const userMsg: TextChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: refineText || `Generate a ${tone} greeting for "${occasion}"`,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (refineText) setChatInput('');
    setLoading(true);
    setError('');

    try {
      const res = await api.post('/events/generate-greeting', {
        eventTitle: occasion,
        country: country || undefined,
        tone,
        customerType: customerType || undefined,
        ...(refineText && latestAssistant
          ? {
              currentSubject: latestAssistant.subject,
              currentBodyText: latestAssistant.bodyText,
              refinementInstruction: refineText,
            }
          : {}),
      });

      const assistantMsg: TextChatMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        subject: res.data?.subject || '',
        bodyText: res.data?.body_text || '',
        bodyHtml: res.data?.body_html || '',
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      setError(
        err?.response?.data?.message || 'Failed to generate greeting with AI.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (
      autoStart &&
      initialEvent.trim() &&
      messages.length === 0 &&
      !autoStartedRef.current
    ) {
      autoStartedRef.current = true;
      void sendToAi();
    }
  }, [autoStart, initialEvent]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[420px] space-y-3 text-xs">
      {/* Top Occasion & Tone Bar */}
      <div className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-bold text-ink">Occasion &amp; Tone</span>
          <div className="inline-flex rounded-lg border border-border bg-white p-0.5 text-[11px]">
            {(['warm', 'formal', 'short'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTone(t)}
                className={`px-2 py-0.5 rounded-md font-semibold capitalize ${
                  tone === t
                    ? 'bg-brand-soft text-brand-text'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={eventTitle}
            onChange={(e) => setEventTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && eventTitle.trim() && !loading) {
                e.preventDefault();
                void sendToAi();
              }
            }}
            placeholder="Holiday or occasion (e.g. Chinese New Year, Eid, Thanksgiving)"
            className="flex-1 h-8 rounded-lg border border-border px-2.5 text-xs bg-white focus:outline-none focus:border-brand"
          />
          <Button
            variant="tonal"
            size="sm"
            disabled={loading || !eventTitle.trim()}
            onClick={() => void sendToAi()}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {messages.length === 0 ? 'Generate' : 'New Draft'}
          </Button>
        </div>
      </div>

      {/* Chat Message History */}
      <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
        {messages.length === 0 && !loading ? (
          <div className="p-6 text-center text-muted space-y-1.5 border border-dashed border-border rounded-xl">
            <Sparkles className="w-6 h-6 mx-auto text-brand-text/70" />
            <div className="font-bold text-ink">Chat with Earthfoam AI</div>
            <p className="text-[11px]">
              Click <strong>Generate</strong> to create your first greeting, then chat below to
              refine it (e.g. &ldquo;mention GOLS organic pillows&rdquo; or &ldquo;make it shorter&rdquo;).
            </p>
          </div>
        ) : null}

        {messages.map((msg) =>
          msg.role === 'user' ? (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[85%] px-3 py-2 rounded-2xl rounded-br-sm bg-brand-bg text-ink font-medium">
                {msg.text}
              </div>
            </div>
          ) : (
            <div key={msg.id} className="flex justify-start">
              <div className="max-w-[95%] w-full p-3 rounded-2xl rounded-bl-sm bg-white border border-border-subtle shadow-sm space-y-2">
                {msg.subject ? (
                  <div className="text-[11px]">
                    <span className="font-bold text-muted">Subject: </span>
                    <span className="font-bold text-ink">{msg.subject}</span>
                  </div>
                ) : null}
                <div className="whitespace-pre-wrap text-xs text-body leading-relaxed bg-surface-subtle rounded-lg p-2.5 border border-border-subtle">
                  {msg.bodyText}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={() => {
                      onApplyToEmail(msg.subject || '', msg.bodyHtml || '');
                      setAppliedId(msg.id);
                      setTimeout(() => setAppliedId(null), 2000);
                    }}
                  >
                    {appliedId === msg.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#067647]" />
                        Sent to Email Body
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        Send to Email Body
                      </>
                    )}
                  </Button>
                  {msg.subject ? (
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() => handleCopy(`subj-${msg.id}`, msg.subject!)}
                    >
                      {copiedKey === `subj-${msg.id}` ? (
                        <Check className="w-3 h-3 text-[#067647]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      Copy Subject
                    </Button>
                  ) : null}
                  {msg.bodyText ? (
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() =>
                        handleCopy(
                          `body-${msg.id}`,
                          msg.bodyText!
                            .replace(/\{\{\s*first_name\s*\}\}/gi, 'Valued Partner')
                            .replace(/\{\{\s*company_name\s*\}\}/gi, 'your team'),
                        )
                      }
                    >
                      {copiedKey === `body-${msg.id}` ? (
                        <Check className="w-3 h-3 text-[#067647]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      Copy Text
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ),
        )}

        {loading ? (
          <div className="p-3 rounded-2xl bg-white border border-border-subtle space-y-2">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
          </div>
        ) : null}

        {error ? (
          <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] text-[11px] font-semibold">
            {error}
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      {/* Bottom Chat Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (chatInput.trim() && !loading) {
            void sendToAi(chatInput);
          }
        }}
        className="flex items-center gap-2 pt-2 border-t border-border-subtle shrink-0"
      >
        <input
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          placeholder={
            latestAssistant
              ? 'Ask AI to refine (e.g. mention GOLS pillows, add factory dates)...'
              : 'Or type custom instructions to generate...'
          }
          className="flex-1 h-9 rounded-lg border border-border px-3 text-xs bg-white focus:outline-none focus:border-brand"
        />
        <Button
          type="submit"
          variant="primary"
          size="md"
          disabled={loading || !chatInput.trim()}
        >
          {loading ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          Send
        </Button>
      </form>
    </div>
  );
};
