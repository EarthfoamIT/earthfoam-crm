import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Image as ImageIcon,
  Paperclip,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import api from '@/lib/api';
import { Button, StatusChip } from '@/components/ui';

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
type LogoBackdrop = 'pill' | 'clean';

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

export const GreetingCardStudio: React.FC<GreetingCardStudioProps> = ({
  eventTitle,
  country,
  onAttachFile,
  embedded = false,
}) => {
  const [open, setOpen] = useState(embedded);
  const [style, setStyle] = useState<CardStyle>('cultural');
  const [aspectRatio, setAspectRatio] = useState<CardAspect>('1:1');
  const [customNote, setCustomNote] = useState('');
  const [logoCorner, setLogoCorner] = useState<LogoCorner>('bottom-right');
  const [logoBackdrop, setLogoBackdrop] = useState<LogoBackdrop>('pill');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [bgDataUrl, setBgDataUrl] = useState<string | null>(null);
  const [concept, setConcept] = useState('');
  const [refineNote, setRefineNote] = useState('');
  const [isCached, setIsCached] = useState(false);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);

  const [copiedImg, setCopiedImg] = useState(false);
  const [attachedOk, setAttachedOk] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!open) return;
    api
      .get('/events/greeting-card-quota')
      .then((res) => setQuota(res.data))
      .catch(() => {});
  }, [open]);

  // Preload Earthfoam logo once
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = '/earthfoam-logo.png';
    img.onload = () => {
      logoImgRef.current = img;
      renderCanvas();
    };
  }, []);

  useEffect(() => {
    if (!bgDataUrl) {
      bgImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      bgImgRef.current = img;
      renderCanvas();
    };
    img.src = bgDataUrl;
  }, [bgDataUrl]);

  const renderCanvas = () => {
    const canvas = canvasRef.current;
    const bgImg = bgImgRef.current;
    if (!canvas || !bgImg) return;

    const W = aspectRatio === '16:9' ? 1200 : 1080;
    const H = aspectRatio === '16:9' ? 630 : 1080;
    canvas.width = W;
    canvas.height = H;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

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

    // 3. Pixel-perfect Earthfoam Logo Overlay
    const logoImg = logoImgRef.current;
    if (logoImg) {
      const targetLogoH = aspectRatio === '16:9' ? 44 : 54;
      const targetLogoW = (logoImg.width / logoImg.height) * targetLogoH;
      const margin = aspectRatio === '16:9' ? 26 : 34;

      let lx = artX + artW - targetLogoW - margin;
      let ly = artY + artH - targetLogoH - margin;
      if (logoCorner === 'bottom-left') {
        lx = artX + margin;
        ly = artY + artH - targetLogoH - margin;
      } else if (logoCorner === 'top-right') {
        lx = artX + artW - targetLogoW - margin;
        ly = artY + margin;
      }

      if (logoBackdrop === 'pill') {
        const px = 16;
        const py = 10;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
        ctx.shadowBlur = 12;
        drawRoundedRectPath(
          ctx,
          lx - px,
          ly - py,
          targetLogoW + px * 2,
          targetLogoH + py * 2,
          16,
        );
        ctx.fill();
        ctx.restore();
      }
      ctx.drawImage(logoImg, lx, ly, targetLogoW, targetLogoH);
    }

    ctx.restore();
  };

  useEffect(() => {
    renderCanvas();
  }, [logoCorner, logoBackdrop, aspectRatio]);

  const handleGenerate = async (opts?: { forceRefresh?: boolean; refinement?: string }) => {
    const titleToUse = String(eventTitle || '').trim() || 'Holiday Greetings';
    const refineText = String(opts?.refinement || '').trim();
    setGenerating(true);
    setError('');
    try {
      const res = await api.post('/events/generate-greeting-card', {
        eventTitle: titleToUse,
        country: country || undefined,
        style,
        aspectRatio,
        customNote: customNote.trim() || undefined,
        forceRefresh: Boolean(opts?.forceRefresh),
        ...(refineText && bgDataUrl
          ? {
              refinementInstruction: refineText,
              previousImageDataUrl: bgDataUrl,
              previousConcept: concept || undefined,
            }
          : {}),
      });
      setBgDataUrl(res.data.image_data_url);
      if (res.data.concept) setConcept(res.data.concept);
      setIsCached(Boolean(res.data.cached));
      if (res.data.quota) setQuota(res.data.quota);
      if (refineText) setRefineNote('');
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Failed to generate greeting card image. Please try again.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Earthfoam_Greeting_${(eventTitle || 'Card').replace(/[^a-z0-9]+/gi, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleCopyImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImg(true);
        setTimeout(() => setCopiedImg(false), 2000);
      } catch {
        setError('Clipboard image copy is not supported in this browser — use Download PNG.');
      }
    }, 'image/png');
  };

  const handleAttachToEmail = () => {
    const canvas = canvasRef.current;
    if (!canvas || !onAttachFile) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const safeName = (eventTitle || 'Greeting').replace(/[^a-z0-9]+/gi, '_');
      const file = new File([blob], `Earthfoam_${safeName}.png`, { type: 'image/png' });
      onAttachFile(file);
      setAttachedOk(true);
      setTimeout(() => setAttachedOk(false), 2000);
    }, 'image/png');
  };

  return (
    <div
      className={
        embedded
          ? 'space-y-3'
          : 'p-2.5 rounded-lg bg-surface-subtle border border-border-subtle space-y-2.5'
      }
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {embedded ? (
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
            <ImageIcon className="w-3.5 h-3.5 text-brand-text" />
            <span>Earthfoam Branded Card Designer</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-ink hover:text-brand-text"
          >
            <ImageIcon className="w-3.5 h-3.5 text-brand-text" />
            <span>AI Holiday Greeting Card (Optional)</span>
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}

        {quota ? (
          <StatusChip
            label={`${quota.user_remaining}/${quota.org_limit} images left today`}
            tone={quota.user_remaining > 0 ? 'neutral' : 'warning'}
          />
        ) : null}
      </div>

      {open ? (
        <div className="space-y-2.5 pt-1 border-t border-border-subtle text-xs">
          {/* Style & Format Row */}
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
                  { id: '1:1', label: 'Square (1:1)' },
                  { id: '16:9', label: 'Banner (16:9)' },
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

            <div className="flex items-center gap-1.5">
              {bgDataUrl ? (
                <Button
                  variant="outlined"
                  size="sm"
                  disabled={generating || (quota ? quota.user_remaining <= 0 : false)}
                  onClick={() => handleGenerate({ forceRefresh: true })}
                >
                  <RefreshCw className={`w-3 h-3 ${generating ? 'animate-spin' : ''}`} />
                  Regenerate
                </Button>
              ) : null}
              <Button
                variant="tonal"
                size="sm"
                disabled={generating || !String(eventTitle || '').trim()}
                onClick={() => handleGenerate({ forceRefresh: false })}
              >
                {generating ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Art Directing...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    {bgDataUrl ? 'Load / Generate' : 'Generate Card (AI)'}
                  </>
                )}
              </Button>
            </div>
          </div>

          <input
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            placeholder="Optional visual note (e.g. lanterns & golden moon, container ship at sea, minimal lotus)"
            className="w-full h-8 rounded-lg border border-border px-2.5 text-xs bg-white focus:outline-none focus:border-brand"
          />

          {error ? (
            <div className="p-2 rounded-lg bg-[#FDE8E7] text-[#B42318] text-[11px] font-semibold">
              {error}
            </div>
          ) : null}

          {/* Live Branded Canvas Preview & Text Controls */}
          {bgDataUrl ? (
            <div
              className={`grid grid-cols-1 ${
                embedded ? '' : 'md:grid-cols-12'
              } gap-3 pt-1 items-start`}
            >
              <div className={embedded ? 'space-y-1.5' : 'md:col-span-7 space-y-1.5'}>
                <div className="rounded-xl overflow-hidden border border-border bg-white p-1.5">
                  <canvas
                    ref={canvasRef}
                    className="w-full h-auto rounded-lg block"
                  />
                </div>
                {concept ? (
                  <div className="text-[11px] text-body bg-surface-subtle rounded-lg px-2.5 py-1.5 border border-border-subtle">
                    <span className="font-bold text-ink">Art Direction:</span> {concept}
                  </div>
                ) : null}
                {isCached ? (
                  <div className="text-[10px] text-muted">
                    Loaded from shared holiday cache ($0 cost · quota unchanged).
                  </div>
                ) : null}

                {/* Conversational Image Refinement */}
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    value={refineNote}
                    onChange={(e) => setRefineNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        refineNote.trim() &&
                        !generating &&
                        !(quota && quota.user_remaining <= 0)
                      ) {
                        e.preventDefault();
                        handleGenerate({ refinement: refineNote });
                      }
                    }}
                    placeholder="Refine this image (e.g. darker matte background, add rubber-tree leaves, warmer lighting)..."
                    className="flex-1 h-8 rounded-lg border border-border px-2.5 text-xs bg-white focus:outline-none focus:border-brand"
                  />
                  <Button
                    variant="outlined"
                    size="sm"
                    disabled={
                      generating ||
                      !refineNote.trim() ||
                      (quota ? quota.user_remaining <= 0 : false)
                    }
                    onClick={() => handleGenerate({ refinement: refineNote })}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Refine Image
                  </Button>
                </div>
              </div>

              <div className={embedded ? 'space-y-2' : 'md:col-span-5 space-y-2'}>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="text-[10px] font-bold text-muted block mb-0.5">
                      Logo Corner
                    </label>
                    <select
                      value={logoCorner}
                      onChange={(e) => setLogoCorner(e.target.value as LogoCorner)}
                      className="w-full h-7 rounded-lg border border-border px-1.5 text-[11px] bg-white"
                    >
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="top-right">Top Right</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-muted block mb-0.5">
                      Logo Style
                    </label>
                    <select
                      value={logoBackdrop}
                      onChange={(e) => setLogoBackdrop(e.target.value as LogoBackdrop)}
                      className="w-full h-7 rounded-lg border border-border px-1.5 text-[11px] bg-white"
                    >
                      <option value="pill">Light Pill Badge</option>
                      <option value="clean">Transparent</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Button variant="outlined" size="sm" onClick={handleCopyImage}>
                    {copiedImg ? (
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
                  <Button variant="outlined" size="sm" onClick={handleDownloadPng}>
                    <Download className="w-3.5 h-3.5" />
                    Download PNG
                  </Button>
                  {onAttachFile ? (
                    <Button variant="tonal" size="sm" onClick={handleAttachToEmail}>
                      {attachedOk ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#067647]" />
                          Attached
                        </>
                      ) : (
                        <>
                          <Paperclip className="w-3.5 h-3.5" />
                          Attach to Email
                        </>
                      )}
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
