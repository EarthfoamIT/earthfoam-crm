import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  ImagePlus,
  LayoutGrid,
  Lightbulb,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, Skeleton, StatusChip } from '@/components/ui';

interface GreetingCardStudioProps {
  eventTitle: string;
  country?: string;
  onAttachFile?: (file: File) => void;
  embedded?: boolean;
  initialTab?: 'studio' | 'gallery';
}

interface QuotaInfo {
  user_used: number;
  user_limit: number;
  user_remaining: number;
  org_used: number;
  org_limit: number;
  org_remaining: number;
}

interface PitchedConcept {
  id: string;
  title: string;
  headline: string;
  concept: string;
  image_prompt: string;
}

interface SavedCardItem {
  cache_key: string;
  event_title: string;
  style: CardStyle;
  aspect_ratio: CardAspect;
  model?: string;
  created_at?: string;
  image_data_url: string;
  framedDataUrl?: string;
}

type CardStyle = 'cultural' | 'brand_twist';
type CardAspect = '1:1' | '16:9';
type LanguageMode = 'english' | 'bilingual';
type LogoCorner = 'bottom-right' | 'bottom-left' | 'top-right';
type LogoTone = 'auto' | 'white' | 'black';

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
  concepts?: PitchedConcept[];
  refPreviewUrl?: string;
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

async function resizeImageFileToDataUrl(file: File, maxDim = 1024): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
    }
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function sampleCornerLuminance(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  try {
    const rx = Math.max(0, Math.floor(x));
    const ry = Math.max(0, Math.floor(y));
    const rw = Math.max(1, Math.floor(w));
    const rh = Math.max(1, Math.floor(h));
    const data = ctx.getImageData(rx, ry, rw, rh).data;
    let total = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      total += 0.299 * r + 0.587 * g + 0.114 * b;
      count++;
    }
    return count > 0 ? total / count : 128;
  } catch {
    return 100;
  }
}

async function composeEarthfoamCard(
  bgDataUrl: string,
  aspectRatio: CardAspect,
  whiteLogo: HTMLImageElement | null,
  blackLogo: HTMLImageElement | null,
  logoCorner: LogoCorner,
  logoTone: LogoTone,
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

  // 3. Pixel-perfect Earthfoam Script Wordmark Overlay with Auto-Contrast
  const refLogo = whiteLogo || blackLogo;
  if (refLogo) {
    const targetLogoW = aspectRatio === '16:9' ? Math.round(W * 0.19) : Math.round(W * 0.23);
    const targetLogoH = (refLogo.height / refLogo.width) * targetLogoW;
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

    let chosenLogo = whiteLogo;
    if (logoTone === 'black') {
      chosenLogo = blackLogo || whiteLogo;
    } else if (logoTone === 'auto') {
      const avgLuma = sampleCornerLuminance(ctx, lx, ly, targetLogoW, targetLogoH);
      chosenLogo = avgLuma >= 145 ? blackLogo || whiteLogo : whiteLogo || blackLogo;
    }

    if (chosenLogo) {
      ctx.save();
      ctx.shadowColor =
        chosenLogo === blackLogo ? 'rgba(255, 255, 255, 0.35)' : 'rgba(0, 0, 0, 0.28)';
      ctx.shadowBlur = 10;
      ctx.drawImage(chosenLogo, lx, ly, targetLogoW, targetLogoH);
      ctx.restore();
    }
  }

  ctx.restore();
  return canvas.toDataURL('image/png');
}

export const GreetingCardStudio: React.FC<GreetingCardStudioProps> = ({
  eventTitle,
  country,
  onAttachFile,
  initialTab = 'studio',
}) => {
  const [studioTab, setStudioTab] = useState<'studio' | 'gallery'>(initialTab);
  const [occasion, setOccasion] = useState(eventTitle || '');
  const [style, setStyle] = useState<CardStyle>('cultural');
  const [aspectRatio, setAspectRatio] = useState<CardAspect>('1:1');
  const [languageMode, setLanguageMode] = useState<LanguageMode>('english');
  const [logoCorner, setLogoCorner] = useState<LogoCorner>('bottom-right');
  const [logoTone, setLogoTone] = useState<LogoTone>('auto');

  const [messages, setMessages] = useState<ImageChatMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [refUploadDataUrl, setRefUploadDataUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [pitching, setPitching] = useState(false);
  const [error, setError] = useState('');
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [savedCards, setSavedCards] = useState<SavedCardItem[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryLoadingMore, setGalleryLoadingMore] = useState(false);
  const [galleryHasMore, setGalleryHasMore] = useState(false);
  const [galleryTotal, setGalleryTotal] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [attachedId, setAttachedId] = useState<string | null>(null);

  const whiteLogoRef = useRef<HTMLImageElement | null>(null);
  const blackLogoRef = useRef<HTMLImageElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadSavedGallery = async (offset = 0, append = false) => {
    if (append) {
      setGalleryLoadingMore(true);
    } else {
      setGalleryLoading(true);
    }
    try {
      const res = await api.get('/events/greeting-cards', {
        params: { limit: 8, offset },
      });
      const rawCards: SavedCardItem[] = res.data?.cards || [];
      const framedCards = await Promise.all(
        rawCards.map(async (c) => ({
          ...c,
          framedDataUrl: await composeEarthfoamCard(
            c.image_data_url,
            c.aspect_ratio || '1:1',
            whiteLogoRef.current,
            blackLogoRef.current,
            logoCorner,
            logoTone,
          ),
        })),
      );
      setSavedCards((prev) => (append ? [...prev, ...framedCards] : framedCards));
      setGalleryHasMore(Boolean(res.data?.has_more));
      setGalleryTotal(Number(res.data?.total || 0));
    } catch {
      // ignore gallery load errors
    } finally {
      if (append) {
        setGalleryLoadingMore(false);
      } else {
        setGalleryLoading(false);
      }
    }
  };

  useEffect(() => {
    api
      .get('/events/greeting-card-quota')
      .then((res) => setQuota(res.data))
      .catch(() => {});

    Promise.all([
      loadImage('/earthfoam-wordmark-white.png').catch(() => null),
      loadImage('/earthfoam-wordmark-black.png').catch(() => null),
    ]).then(([wImg, bImg]) => {
      whiteLogoRef.current = wImg;
      blackLogoRef.current = bImg;
      void loadSavedGallery();
    });
  }, []);

  useEffect(() => {
    if (eventTitle && !occasion) {
      setOccasion(eventTitle);
    }
  }, [eventTitle]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, generating, pitching]);

  // Re-composite existing chat & gallery images locally ($0 cost) when logo corner or tone changes
  useEffect(() => {
    if (messages.length === 0 && savedCards.length === 0) return;
    let cancelled = false;
    (async () => {
      if (messages.length > 0) {
        const updated = await Promise.all(
          messages.map(async (m) => {
            if (m.role !== 'assistant' || !m.rawBgDataUrl) return m;
            const framed = await composeEarthfoamCard(
              m.rawBgDataUrl,
              m.aspectRatio || aspectRatio,
              whiteLogoRef.current,
              blackLogoRef.current,
              logoCorner,
              logoTone,
            );
            return { ...m, framedDataUrl: framed };
          }),
        );
        if (!cancelled) setMessages(updated);
      }
      if (savedCards.length > 0) {
        const updatedSaved = await Promise.all(
          savedCards.map(async (c) => ({
            ...c,
            framedDataUrl: await composeEarthfoamCard(
              c.image_data_url,
              c.aspect_ratio || '1:1',
              whiteLogoRef.current,
              blackLogoRef.current,
              logoCorner,
              logoTone,
            ),
          })),
        );
        if (!cancelled) setSavedCards(updatedSaved);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [logoCorner, logoTone]);

  const latestAssistantImg = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.rawBgDataUrl);

  const handlePitchConcepts = async () => {
    const titleToUse = String(occasion || eventTitle || '').trim() || 'Holiday Greetings';
    setMessages((prev) => [
      ...prev,
      {
        id: `cu-${Date.now()}`,
        role: 'user',
        text: `Pitch 3 ${style === 'brand_twist' ? 'Earthfoam Twist' : 'Festive Cultural'} (${languageMode === 'bilingual' ? 'Local + EN' : 'English'}) concepts for "${titleToUse}"`,
      },
    ]);
    setPitching(true);
    setError('');
    try {
      const res = await api.post('/events/greeting-card-concepts', {
        eventTitle: titleToUse,
        country: country || undefined,
        style,
        aspectRatio,
        languageMode,
        customNote: chatInput.trim() || undefined,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `ca-${Date.now()}`,
          role: 'assistant',
          concepts: res.data?.concepts || [],
          aspectRatio,
        },
      ]);
      if (chatInput.trim()) setChatInput('');
    } catch (err: any) {
      setError(
        err?.response?.data?.message || 'Failed to pitch concepts. Please try again.',
      );
    } finally {
      setPitching(false);
    }
  };

  const sendImageRequest = async (opts?: {
    forceRefresh?: boolean;
    instruction?: string;
    isRefinement?: boolean;
    selectedConcept?: PitchedConcept;
  }) => {
    const titleToUse = String(occasion || eventTitle || '').trim() || 'Holiday Greetings';
    const instr = String(opts?.instruction || '').trim();
    const refUpload = refUploadDataUrl;
    const isRefine = Boolean(
      !refUpload && !opts?.selectedConcept && opts?.isRefinement && instr && latestAssistantImg?.rawBgDataUrl,
    );

    const userText = opts?.selectedConcept
      ? `Render concept: "${opts.selectedConcept.title}"`
      : refUpload
        ? instr
          ? `Cater uploaded sample for Earthfoam: ${instr}`
          : `Cater uploaded sample image for "${titleToUse}"`
        : isRefine
          ? instr
          : instr
            ? `Generate ${style === 'brand_twist' ? 'Earthfoam Twist' : 'Festive Cultural'} (${aspectRatio}) card: ${instr}`
            : `Generate ${style === 'brand_twist' ? 'Earthfoam Twist' : 'Festive Cultural'} (${aspectRatio}) card for "${titleToUse}"`;

    setMessages((prev) => [
      ...prev,
      {
        id: `iu-${Date.now()}`,
        role: 'user',
        text: userText,
        refPreviewUrl: refUpload || undefined,
      },
    ]);
    if (instr) setChatInput('');
    if (refUpload) setRefUploadDataUrl(null);
    setGenerating(true);
    setError('');

    try {
      const res = await api.post('/events/generate-greeting-card', {
        eventTitle: titleToUse,
        country: country || undefined,
        style,
        aspectRatio,
        languageMode,
        customNote: !isRefine && instr ? instr : undefined,
        forceRefresh: Boolean(opts?.forceRefresh),
        ...(opts?.selectedConcept
          ? {
              selectedConcept: `${opts.selectedConcept.title}: ${opts.selectedConcept.concept}`,
              selectedImagePrompt: opts.selectedConcept.image_prompt,
            }
          : {}),
        ...(refUpload ? { referenceImageDataUrl: refUpload } : {}),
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
        whiteLogoRef.current,
        blackLogoRef.current,
        logoCorner,
        logoTone,
      );

      if (res.data.quota) setQuota(res.data.quota);

      setMessages((prev) => [
        ...prev,
        {
          id: `ia-${Date.now()}`,
          role: 'assistant',
          cacheKey: res.data.cache_key || undefined,
          rawBgDataUrl: rawUrl,
          framedDataUrl: framedUrl,
          aspectRatio,
          concept: res.data.concept || '',
          cached: Boolean(res.data.cached),
        },
      ]);

      if (!res.data.cached) {
        void loadSavedGallery();
      }
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Failed to generate greeting card image. Please try again.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const dataUrlToBlob = (dataUrl: string): Blob => {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) {
      throw new Error('Invalid data URL');
    }
    const header = dataUrl.slice(0, commaIdx);
    const data = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/^data:([^;,]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    if (/;base64/i.test(header)) {
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(data)], { type: mime });
  };

  const handleDownloadPng = (framedDataUrl: string, nameHint?: string) => {
    const a = document.createElement('a');
    a.href = framedDataUrl;
    a.download = `Earthfoam_Greeting_${(nameHint || occasion || eventTitle || 'Card').replace(/[^a-z0-9]+/gi, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleCopyImage = async (id: string, framedDataUrl: string) => {
    try {
      const blob = dataUrlToBlob(framedDataUrl);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError('Clipboard image copy is not supported in this browser — use Download PNG.');
    }
  };

  const handleAttachToEmail = async (id: string, framedDataUrl: string, nameHint?: string) => {
    if (!onAttachFile) return;
    const blob = dataUrlToBlob(framedDataUrl);
    const safeName = (nameHint || occasion || eventTitle || 'Greeting').replace(/[^a-z0-9]+/gi, '_');
    const file = new File([blob], `Earthfoam_${safeName}.png`, { type: 'image/png' });
    onAttachFile(file);
    setAttachedId(id);
    setTimeout(() => setAttachedId(null), 2000);
  };

  const quotaExhausted = quota ? quota.user_remaining <= 0 : false;

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[480px] space-y-2.5 text-xs">
      {/* Studio vs Saved Gallery Tab Switcher */}
      <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="inline-flex rounded-xl border border-border bg-surface-subtle p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => setStudioTab('studio')}
            className={`px-3 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 ${
              studioTab === 'studio'
                ? 'bg-white text-ink shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Sparkles className="w-3 h-3 text-brand-text" />
            AI Studio
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('gallery')}
            className={`px-3 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 ${
              studioTab === 'gallery'
                ? 'bg-white text-ink shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            <LayoutGrid className="w-3 h-3 text-brand-text" />
            Saved Gallery ({savedCards.length})
          </button>
        </div>

        {quota ? (
          <StatusChip
            label={`${quota.user_remaining}/${quota.org_limit} images left today`}
            tone={quota.user_remaining > 0 ? 'neutral' : 'warning'}
          />
        ) : null}
      </div>

      {studioTab === 'gallery' ? (
        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
          {galleryLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={`sk-gal-${i}`} className="h-52 w-full rounded-xl" />
              ))}
            </div>
          ) : savedCards.length === 0 ? (
            <div className="p-8 text-center text-muted border border-dashed border-border rounded-xl space-y-1">
              <LayoutGrid className="w-6 h-6 mx-auto text-muted/60" />
              <div className="font-bold text-ink">No saved holiday cards yet</div>
              <p className="text-[11px]">
                Generated cards are automatically saved here so your team can reuse them for $0.
              </p>
            </div>
          ) : (
            <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {savedCards.map((card) => (
                <div
                  key={card.cache_key}
                  className="p-2 rounded-xl bg-white border border-border-subtle space-y-2"
                >
                  {card.framedDataUrl ? (
                    <img
                      src={card.framedDataUrl}
                      alt={card.event_title}
                      className="w-full h-auto rounded-lg border border-border-subtle block"
                    />
                  ) : null}
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-ink truncate text-[11px]">
                      {card.event_title}
                    </span>
                    <span className="text-[10px] text-muted shrink-0">
                      {card.aspect_ratio} · $0 reuse
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {onAttachFile && card.framedDataUrl ? (
                      <Button
                        variant="tonal"
                        size="sm"
                        onClick={() =>
                          void handleAttachToEmail(
                            `gal-${card.cache_key}`,
                            card.framedDataUrl!,
                            card.event_title,
                          )
                        }
                      >
                        {attachedId === `gal-${card.cache_key}` ? (
                          <Check className="w-3 h-3 text-[#067647]" />
                        ) : (
                          <Paperclip className="w-3 h-3" />
                        )}
                        Attach
                      </Button>
                    ) : null}
                    {card.framedDataUrl ? (
                      <>
                        <Button
                          variant="outlined"
                          size="sm"
                          onClick={() =>
                            void handleCopyImage(`gal-${card.cache_key}`, card.framedDataUrl!)
                          }
                        >
                          {copiedId === `gal-${card.cache_key}` ? (
                            <Check className="w-3 h-3 text-[#067647]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          Copy
                        </Button>
                        <Button
                          variant="outlined"
                          size="sm"
                          onClick={() =>
                            handleDownloadPng(card.framedDataUrl!, card.event_title)
                          }
                        >
                          <Download className="w-3 h-3" />
                        </Button>
                      </>
                    ) : null}
                    <Button
                      variant="outlined"
                      size="sm"
                      onClick={() => {
                        setMessages((prev) => [
                          ...prev,
                          {
                            id: `gal-load-${Date.now()}`,
                            role: 'assistant',
                            cacheKey: card.cache_key,
                            rawBgDataUrl: card.image_data_url,
                            framedDataUrl: card.framedDataUrl,
                            aspectRatio: card.aspect_ratio || '1:1',
                            concept: `Loaded saved "${card.event_title}" card`,
                            cached: true,
                          },
                        ]);
                        setStudioTab('studio');
                      }}
                    >
                      <Wand2 className="w-3 h-3" />
                      Refine
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            {galleryHasMore ? (
              <div className="pt-2 flex justify-center">
                <Button
                  variant="outlined"
                  size="sm"
                  disabled={galleryLoadingMore}
                  onClick={() => void loadSavedGallery(savedCards.length, true)}
                >
                  {galleryLoadingMore
                    ? 'Loading...'
                    : `Load more (${savedCards.length}/${galleryTotal})`}
                </Button>
              </div>
            ) : null}
            </>
          )}
        </div>
      ) : (
        <>
          {/* Top Studio Controls */}
          <div className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle space-y-2 shrink-0">
            <input
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              placeholder="Holiday or occasion (e.g. New Year 2027, Chinese New Year, Eid)"
              aria-label="Holiday or occasion"
              className="w-full h-8 rounded-lg border border-border px-2.5 text-xs font-semibold bg-white focus:outline-none focus:border-brand"
            />
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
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

              <div className="inline-flex rounded-lg border border-border bg-white p-0.5 text-[11px]">
                {[
                  { id: 'english', label: 'English' },
                  { id: 'bilingual', label: 'Local + EN' },
                ].map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setLanguageMode(l.id as LanguageMode)}
                    className={`px-2 py-0.5 rounded-md font-semibold ${
                      languageMode === l.id
                        ? 'bg-brand-soft text-brand-text'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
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
                  <option value="auto">Logo: Auto Contrast</option>
                  <option value="white">Logo: White</option>
                  <option value="black">Logo: Black</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="outlined"
                  size="sm"
                  disabled={generating || pitching || !String(occasion || '').trim()}
                  onClick={() => void handlePitchConcepts()}
                  title="Preview 3 creative concepts before spending an image credit"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {pitching ? 'Pitching...' : 'Pitch 3 Concepts'}
                </Button>
                <Button
                  variant="tonal"
                  size="sm"
                  disabled={
                    generating ||
                    pitching ||
                    (!String(occasion || '').trim() && !refUploadDataUrl) ||
                    (Boolean(latestAssistantImg) && quotaExhausted)
                  }
                  onClick={() =>
                    void sendImageRequest({
                      forceRefresh: Boolean(latestAssistantImg),
                    })
                  }
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {latestAssistantImg ? 'New Image' : 'Generate Card'}
                </Button>
              </div>
            </div>
          </div>

          {/* Visual Chat Stream */}
          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
            {messages.length === 0 && !generating && !pitching ? (
              <div className="p-6 text-center text-muted space-y-1.5 border border-dashed border-border rounded-xl">
                <ImageIcon className="w-6 h-6 mx-auto text-brand-text/70" />
                <div className="font-bold text-ink">AI Holiday Card Designer</div>
                <p className="text-[11px]">
                  Click <strong>Pitch 3 Concepts</strong> (free preview) or{' '}
                  <strong>Generate Card</strong>, or upload a sample greeting below to cater it
                  for Earthfoam.
                </p>
              </div>
            ) : null}

            {messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] px-3 py-2 rounded-2xl rounded-br-sm bg-brand-bg text-ink font-medium space-y-1.5">
                    {msg.refPreviewUrl ? (
                      <img
                        src={msg.refPreviewUrl}
                        alt="Sample inspiration"
                        className="max-h-28 w-auto rounded-lg border border-border-subtle"
                      />
                    ) : null}
                    <div>{msg.text}</div>
                  </div>
                </div>
              ) : msg.concepts ? (
                <div key={msg.id} className="flex justify-start">
                  <div className="max-w-[96%] w-full p-2.5 rounded-2xl rounded-bl-sm bg-white border border-border-subtle shadow-sm space-y-2">
                    <div className="text-[11px] font-bold text-ink flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-brand-text" />
                      Pick a concept to render (uses 1 image credit):
                    </div>
                    <div className="space-y-2">
                      {msg.concepts.map((c) => (
                        <div
                          key={c.id}
                          className="p-2.5 rounded-xl bg-surface-subtle border border-border-subtle flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-extrabold text-ink">{c.title}</div>
                            <div className="text-[11px] font-semibold text-brand-text">
                              &ldquo;{c.headline}&rdquo;
                            </div>
                            <div className="text-[11px] text-body leading-snug">{c.concept}</div>
                          </div>
                          <Button
                            variant="tonal"
                            size="sm"
                            disabled={generating || quotaExhausted}
                            onClick={() => void sendImageRequest({ selectedConcept: c })}
                          >
                            Render
                          </Button>
                        </div>
                      ))}
                    </div>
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

            {pitching || generating ? (
              <div className="p-3 rounded-2xl bg-white border border-border-subtle space-y-2">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className={pitching ? 'h-24 w-full rounded-xl' : 'h-56 w-full rounded-xl'} />
              </div>
            ) : null}

            {error ? (
              <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] text-[11px] font-semibold">
                {error}
              </div>
            ) : null}

            <div ref={bottomRef} />
          </div>

          {/* Attached Sample Preview Chip */}
          {refUploadDataUrl ? (
            <div className="px-2.5 py-1.5 rounded-lg bg-brand-soft/40 border border-brand/30 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <img
                  src={refUploadDataUrl}
                  alt="Sample"
                  className="h-9 w-9 rounded object-cover border border-border"
                />
                <span className="text-[11px] font-semibold text-ink">
                  Sample image ready — add instructions or click Send to cater for Earthfoam
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRefUploadDataUrl(null)}
                className="text-muted hover:text-[#B42318]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : null}

          {/* Bottom Visual Chat Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (generating || pitching) return;
              if (refUploadDataUrl) {
                void sendImageRequest({ instruction: chatInput });
              } else if (chatInput.trim()) {
                void sendImageRequest({
                  instruction: chatInput,
                  isRefinement: Boolean(latestAssistantImg),
                });
              }
            }}
            className="flex items-center gap-1.5 pt-2 border-t border-border-subtle shrink-0"
          >
            <label
              className="h-9 px-2.5 rounded-lg border border-border bg-white text-ink hover:bg-surface-muted inline-flex items-center gap-1 cursor-pointer shrink-0 text-[11px] font-semibold"
              title="Upload a sample greeting image to cater for Earthfoam"
            >
              <ImagePlus className="w-4 h-4 text-brand-text" />
              <span className="hidden sm:inline">Sample</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const resized = await resizeImageFileToDataUrl(file, 1024);
                    setRefUploadDataUrl(resized);
                  } catch {
                    setError('Could not read the uploaded image.');
                  }
                }}
              />
            </label>
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={quotaExhausted && Boolean(latestAssistantImg) && !refUploadDataUrl}
              placeholder={
                refUploadDataUrl
                  ? 'How should we cater this sample for Earthfoam? (optional)'
                  : latestAssistantImg
                    ? 'Refine image (e.g. matte black slate, rubber-tree leaves, warmer glow)...'
                    : 'Creative note (or click Pitch 3 Concepts / Generate)...'
              }
              className="flex-1 h-9 rounded-lg border border-border px-3 text-xs bg-white focus:outline-none focus:border-brand disabled:bg-surface-muted"
            />
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={
                generating ||
                pitching ||
                (!refUploadDataUrl && !chatInput.trim()) ||
                (quotaExhausted && (Boolean(latestAssistantImg) || Boolean(refUploadDataUrl)))
              }
            >
              {generating ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              {refUploadDataUrl ? 'Cater' : latestAssistantImg ? 'Refine' : 'Send'}
            </Button>
          </form>
        </>
      )}
    </div>
  );
};
