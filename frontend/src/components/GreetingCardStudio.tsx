import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, Skeleton, StatusChip } from '@/components/ui';

interface GreetingCardStudioProps {
  eventTitle: string;
  country?: string;
  onAttachFile?: (file: File) => void;
  embedded?: boolean;
}

interface QuotaInfo {
  user_used: number;
  user_limit: number;
  user_remaining: number;
  org_used: number;
  org_limit: number;
  org_remaining: number;
}

type CardStyle = 'cultural' | 'brand_twist';
type CardAspect = '1:1' | '16:9';
type LogoCorner = 'bottom-right' | 'bottom-left' | 'top-right';
type LogoTone = 'white' | 'black';

interface ImageChatMsg {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  cacheKey?: string;
  rawBgDataUrl?: string;
  framedDataUrl?: string;
  aspectRatio?: CardAspect;
  concept?: string;
  cached?: boolean;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function composeEarthfoamCard(
  bgDataUrl: string,
  aspectRatio: CardAspect,
  logoImg: HTMLImageElement | null,
  logoCorner: LogoCorner,
): Promise<string> {
  const bgImg = await loadImage(bgDataUrl);
  const W = aspectRatio === '16:9' ? 1200 : 1080;
  const H = aspectRatio === '16:9' ? 630 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return bgDataUrl;

  // 1. Signature Earthfoam cream postcard frame
  ctx.fillStyle = '#FBF9F5';
  ctx.fillRect(0, 0, W, H);

  const pad = aspectRatio === '16:9' ? 28 : 44;
  const artX = pad;
  const artY = pad;
  const artW = W - pad * 2;
  const artH = H - pad * 2;

  // 2. Rounded-corner artwork clip
  ctx.save();
  drawRoundedRectPath(ctx, artX, artY, artW, artH, 34);
  ctx.clip();

  // Cover-crop background image into art box
  const imgRatio = bgImg.width / bgImg.height;
  const boxRatio = artW / artH;
  let drawW = artW;
  let drawH = artH;
  let drawX = artX;
  let drawY = artY;
  if (imgRatio > boxRatio) {
    drawH = artH;
    drawW = artH * imgRatio;
    drawX = artX - (drawW - artW) / 2;
  } else {
    drawW = artW;
    drawH = artW / imgRatio;
    drawY = artY - (drawH - artH) / 2;
  }
  ctx.drawImage(bgImg, drawX, drawY, drawW, drawH);

  // 3. Pixel-perfect Earthfoam Script Wordmark Overlay (no pill box)
  if (logoImg) {
    const targetLogoW = aspectRatio === '16:9' ? Math.round(W * 0.19) : Math.round(W * 0.23);
    const targetLogoH = (logoImg.height / logoImg.width) * targetLogoW;
    const margin = aspectRatio === '16:9' ? 28 : 38;

    let lx = artX + artW - targetLogoW - margin;
    let ly = artY + artH - targetLogoH - margin;
    if (logoCorner === 'bottom-left') {
      lx = artX + margin;
      ly = artY + artH - targetLogoH - margin;
    } else if (logoCorner === 'top-right') {
      lx = artX + artW - targetLogoW - margin;
      ly = artY + margin;
    }

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 10;
    ctx.drawImage(logoImg, lx, ly, targetLogoW, targetLogoH);
    ctx.restore();
  }

  ctx.restore();
  return canvas.toDataURL('image/png');
}

export const GreetingCardStudio: React.FC<GreetingCardStudioProps> = ({
  eventTitle,
  country,
  onAttachFile,
}) => {
  const [style, setStyle] = useState<CardStyle>('cultural');
  const [aspectRatio, setAspectRatio] = useState<CardAspect>('1:1');
  const [logoCorner, setLogoCorner] = useState<LogoCorner>('bottom-right');
  const [logoTone, setLogoTone] = useState<LogoTone>('white');

  const [messages, setMessages] = useState<ImageChatMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [attachedId, setAttachedId] = useState<string | null>(null);

  const whiteLogoRef = useRef<HTMLImageElement | null>(null);
  const blackLogoRef = useRef<HTMLImageElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const getActiveLogo = () =>
    logoTone === 'black' ? blackLogoRef.current : whiteLogoRef.current;

  useEffect(() => {
    api
      .get('/events/greeting-card-quota')
      .then((res) => setQuota(res.data))
      .catch(() => {});

    loadImage('/earthfoam-wordmark-white.png')
      .then((img) => {
        whiteLogoRef.current = img;
      })
      .catch(() => {});
    loadImage('/earthfoam-wordmark-black.png')
      .then((img) => {
        blackLogoRef.current = img;
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, generating]);

  // Re-composite existing chat images locally ($0 cost) when logo corner or tone changes
  useEffect(() => {
    if (messages.length === 0) return;
    let cancelled = false;
    (async () => {
      const activeLogo = getActiveLogo();
      const updated = await Promise.all(
        messages.map(async (m) => {
          if (m.role !== 'assistant' || !m.rawBgDataUrl) return m;
          const framed = await composeEarthfoamCard(
            m.rawBgDataUrl,
            m.aspectRatio || aspectRatio,
            activeLogo,
            logoCorner,
          );
          return { ...m, framedDataUrl: framed };
        }),
      );
      if (!cancelled) setMessages(updated);
    })();
    return () => {
      cancelled = true;
    };
  }, [logoCorner, logoTone]);

  const latestAssistantImg = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.rawBgDataUrl);

  const sendImageRequest = async (opts?: {
    forceRefresh?: boolean;
    instruction?: string;
    isRefinement?: boolean;
  }) => {
    const titleToUse = String(eventTitle || '').trim() || 'Holiday Greetings';
    const instr = String(opts?.instruction || '').trim();
    const isRefine = Boolean(opts?.isRefinement && instr && latestAssistantImg?.rawBgDataUrl);

    const userBubble: ImageChatMsg = {
      id: `iu-${Date.now()}`,
      role: 'user',
      text: isRefine
        ? instr
        : instr
          ? `Generate ${style === 'brand_twist' ? 'Earthfoam Twist' : 'Festive Cultural'} (${aspectRatio}) card: ${instr}`
          : `Generate ${style === 'brand_twist' ? 'Earthfoam Twist' : 'Festive Cultural'} (${aspectRatio}) card for "${titleToUse}"`,
    };
    setMessages((prev) => [...prev, userBubble]);
    if (instr) setChatInput('');
    setGenerating(true);
    setError('');

    try {
      const res = await api.post('/events/generate-greeting-card', {
        eventTitle: titleToUse,
        country: country || undefined,
        style,
        aspectRatio,
        customNote: !isRefine && instr ? instr : undefined,
        forceRefresh: Boolean(opts?.forceRefresh),
        ...(isRefine
          ? {
              refinementInstruction: instr,
              previousCacheKey: latestAssistantImg!.cacheKey || undefined,
              previousConcept: latestAssistantImg!.concept || undefined,
            }
          : {}),
      });

      const rawUrl: string = res.data.image_data_url;
      const framedUrl = await composeEarthfoamCard(
        rawUrl,
        aspectRatio,
        getActiveLogo(),
        logoCorner,
      );

      if (res.data.quota) setQuota(res.data.quota);

      const assistantBubble: ImageChatMsg = {
        id: `ia-${Date.now()}`,
        role: 'assistant',
        cacheKey: res.data.cache_key || undefined,
        rawBgDataUrl: rawUrl,
        framedDataUrl: framedUrl,
        aspectRatio,
        concept: res.data.concept || '',
        cached: Boolean(res.data.cached),
      };
      setMessages((prev) => [...prev, assistantBubble]);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Failed to generate greeting card image. Please try again.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const dataUrlToBlob = async (dataUrl: string): Promise<Blob> => {
    const resp = await fetch(dataUrl);
    return resp.blob();
  };

  const handleDownloadPng = (framedDataUrl: string) => {
    const a = document.createElement('a');
    a.href = framedDataUrl;
    a.download = `Earthfoam_Greeting_${(eventTitle || 'Card').replace(/[^a-z0-9]+/gi, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleCopyImage = async (id: string, framedDataUrl: string) => {
    try {
      const blob = await dataUrlToBlob(framedDataUrl);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError('Clipboard image copy is not supported in this browser — use Download PNG.');
    }
  };

  const handleAttachToEmail = async (id: string, framedDataUrl: string) => {
    if (!onAttachFile) return;
    const blob = await dataUrlToBlob(framedDataUrl);
    const safeName = (eventTitle || 'Greeting').replace(/[^a-z0-9]+/gi, '_');
    const file = new File([blob], `Earthfoam_${safeName}.png`, { type: 'image/png' });
    onAttachFile(file);
    setAttachedId(id);
    setTimeout(() => setAttachedId(null), 2000);
  };

  const quotaExhausted = quota ? quota.user_remaining <= 0 : false;

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[460px] space-y-3 text-xs">
      {/* Top Studio Controls */}
      <div className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="inline-flex rounded-lg border border-border bg-white p-0.5 text-[11px]">
              {[
                { id: 'cultural', label: 'Festive Cultural' },
                { id: 'brand_twist', label: 'Earthfoam Twist' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStyle(s.id as CardStyle)}
                  className={`px-2 py-0.5 rounded-md font-semibold ${
                    style === s.id
                      ? 'bg-brand-soft text-brand-text'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-border bg-white p-0.5 text-[11px]">
              {[
                { id: '1:1', label: '1:1' },
                { id: '16:9', label: '16:9' },
              ].map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAspectRatio(a.id as CardAspect)}
                  className={`px-2 py-0.5 rounded-md font-semibold ${
                    aspectRatio === a.id
                      ? 'bg-brand-soft text-brand-text'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          {quota ? (
            <StatusChip
              label={`${quota.user_remaining}/${quota.org_limit} images left today`}
              tone={quota.user_remaining > 0 ? 'neutral' : 'warning'}
            />
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <select
              value={logoCorner}
              onChange={(e) => setLogoCorner(e.target.value as LogoCorner)}
              aria-label="Logo Corner"
              className="h-7 rounded-lg border border-border px-2 text-[11px] bg-white"
            >
              <option value="bottom-right">Logo: Bottom Right</option>
              <option value="bottom-left">Logo: Bottom Left</option>
              <option value="top-right">Logo: Top Right</option>
            </select>
            <select
              value={logoTone}
              onChange={(e) => setLogoTone(e.target.value as LogoTone)}
              aria-label="Logo Color"
              className="h-7 rounded-lg border border-border px-2 text-[11px] bg-white"
            >
              <option value="white">Logo: White (Dark BG)</option>
              <option value="black">Logo: Black (Light BG)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            {latestAssistantImg ? (
              <Button
                variant="outlined"
                size="sm"
                disabled={generating || quotaExhausted}
                onClick={() => void sendImageRequest({ forceRefresh: true })}
              >
                <RefreshCw className={`w-3 h-3 ${generating ? 'animate-spin' : ''}`} />
                New Concept
              </Button>
            ) : (
              <Button
                variant="tonal"
                size="sm"
                disabled={generating || !String(eventTitle || '').trim()}
                onClick={() => void sendImageRequest({ forceRefresh: false })}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Generate Card
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Visual Chat Stream */}
      <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
        {messages.length === 0 && !generating ? (
          <div className="p-6 text-center text-muted space-y-1.5 border border-dashed border-border rounded-xl">
            <ImageIcon className="w-6 h-6 mx-auto text-brand-text/70" />
            <div className="font-bold text-ink">AI Holiday Card Designer</div>
            <p className="text-[11px]">
              Click <strong>Generate Card</strong> to create a studio-grade Earthfoam holiday card,
              then chat below to refine colors, mood, or details (within the 5/day cap).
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
              <div className="max-w-[95%] w-full p-2.5 rounded-2xl rounded-bl-sm bg-white border border-border-subtle shadow-sm space-y-2">
                {msg.concept ? (
                  <div className="text-[11px] text-body">
                    <span className="font-bold text-ink">Art Direction:</span> {msg.concept}
                  </div>
                ) : null}

                {msg.framedDataUrl ? (
                  <img
                    src={msg.framedDataUrl}
                    alt="Earthfoam Holiday Greeting Card"
                    className="w-full h-auto rounded-xl border border-border-subtle block"
                  />
                ) : null}

                {msg.cached ? (
                  <div className="text-[10px] text-muted">
                    Loaded from shared holiday cache ($0 cost · quota unchanged).
                  </div>
                ) : null}

                {msg.framedDataUrl ? (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {onAttachFile ? (
                      <Button
                        variant="tonal"
                        size="sm"
                        onClick={() => void handleAttachToEmail(msg.id, msg.framedDataUrl!)}
                      >
                        {attachedId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#067647]" />
                            Attached to Email
                          </>
                        ) : (
                          <>
                            <Paperclip className="w-3.5 h-3.5" />
                            Attach to Email
                          </>
                        )}
                      </Button>
                    ) : null}
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() => void handleCopyImage(msg.id, msg.framedDataUrl!)}
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#067647]" />
                          Copied Image
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy Image
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() => handleDownloadPng(msg.framedDataUrl!)}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PNG
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          ),
        )}

        {generating ? (
          <div className="p-3 rounded-2xl bg-white border border-border-subtle space-y-2">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-56 w-full rounded-xl" />
          </div>
        ) : null}

        {error ? (
          <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] text-[11px] font-semibold">
            {error}
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      {/* Bottom Visual Chat Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (chatInput.trim() && !generating) {
            void sendImageRequest({
              instruction: chatInput,
              isRefinement: Boolean(latestAssistantImg),
            });
          }
        }}
        className="flex items-center gap-2 pt-2 border-t border-border-subtle shrink-0"
      >
        <input
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          disabled={quotaExhausted && Boolean(latestAssistantImg)}
          placeholder={
            latestAssistantImg
              ? 'Refine image (e.g. matte black slate, rubber-tree leaves, warmer glow)...'
              : 'Optional creative direction before generating...'
          }
          className="flex-1 h-9 rounded-lg border border-border px-3 text-xs bg-white focus:outline-none focus:border-brand disabled:bg-surface-muted"
        />
        <Button
          type="submit"
          variant="primary"
          size="md"
          disabled={
            generating ||
            (!latestAssistantImg && !String(eventTitle || '').trim()) ||
            (Boolean(latestAssistantImg) && (!chatInput.trim() || quotaExhausted))
          }
        >
          {generating ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          {latestAssistantImg ? 'Refine' : 'Send'}
        </Button>
      </form>
    </div>
  );
};
