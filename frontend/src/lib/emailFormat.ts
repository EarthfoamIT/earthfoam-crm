export function splitQuotedReply(rawText?: string | null): {
  mainText: string;
  quotedText: string;
} {
  if (!rawText) return { mainText: '', quotedText: '' };
  const text = String(rawText).replace(/\r\n/g, '\n');

  const markers: RegExp[] = [
    // Gmail / Apple Mail: "On Tue, Dec 30, 2026 at 10:15 AM John Doe <john@...> wrote:"
    /\n\s*On\s+[^\n]{8,160}?\bwrote:\s*\n/i,
    /\n\s*On\s+[^\n]{8,120}\n[^\n]{0,120}?\bwrote:\s*\n/i,
    // Outlook / IceWarp / standard separators
    /\n\s*-{3,}\s*Original Message\s*-{3,}\s*\n/i,
    /\n\s*-{5,}\s*Forwarded message\s*-{5,}\s*\n/i,
    /\n\s*_{10,}\s*\n\s*From:\s*[^\n]+/i,
    /\n\s*From:\s*[^\n]+\n\s*(?:Sent|Date):\s*[^\n]+/i,
    // Standard ">" quote block (at least 2 consecutive quoted lines or 1 long quote line)
    /\n\s*>\s*[^\n]*(?:\n\s*>[^\n]*)+/,
  ];

  let splitIdx = -1;
  for (const re of markers) {
    const match = re.exec(text);
    if (match && match.index > 0) {
      if (splitIdx === -1 || match.index < splitIdx) {
        splitIdx = match.index;
      }
    }
  }

  if (splitIdx <= 0) {
    return { mainText: text.trim(), quotedText: '' };
  }

  const mainText = text.slice(0, splitIdx).trim();
  const quotedText = text.slice(splitIdx).trim();
  if (!mainText) {
    return { mainText: text.trim(), quotedText: '' };
  }
  return { mainText, quotedText };
}

export function normalizeThreadSubject(subject?: string | null): string {
  const cleaned = String(subject || '')
    .replace(/^(?:\s*(?:re|fwd?|aw|sv|vs)\s*:\s*)+/i, '')
    .trim();
  return cleaned || '(no subject)';
}

export function getInitials(label?: string | null): string {
  const clean = String(label || '').trim();
  if (!clean) return '?';
  const namePart = clean.includes('@') ? clean.split('@')[0] : clean;
  const words = namePart
    .replace(/[._-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return namePart.slice(0, 2).toUpperCase();
}

export function formatSmartEmailTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export type ThreadTopicTone = 'brand' | 'info' | 'success' | 'warning' | 'neutral';

export interface ThreadTopicTag {
  label: string;
  tone: ThreadTopicTone;
}

const TOPIC_RULES: Array<{ label: string; tone: ThreadTopicTone; re: RegExp }> = [
  {
    label: 'Pricing',
    tone: 'brand',
    re: /\b(price|prices|pricing|quote|quotes|quoted|quotation|rate|rates|cost|costs|proforma|cif|fob|discount)\b/i,
  },
  {
    label: 'Samples',
    tone: 'info',
    re: /\b(sample|samples|sampling|swatch|swatches|trial|test piece|prototype)\b/i,
  },
  {
    label: 'PO / Order',
    tone: 'success',
    re: /\b(po|purchase order|order no|order confirmation|container|containers|qty|quantity|production confirmation)\b/i,
  },
  {
    label: 'Shipment',
    tone: 'neutral',
    re: /\b(ship|ships|shipped|shipping|shipment|shipments|vessel|bl|bill of lading|eta|etd|tracking|freight|port|dispatch|dispatched|delivery)\b/i,
  },
  {
    label: 'QC / Spec',
    tone: 'warning',
    re: /\b(qc|quality|density|ild|spec|specs|specification|firmness|complaint|defect|issue)\b/i,
  },
  {
    label: 'Certificates',
    tone: 'info',
    re: /\b(gols|oeko|certif\w*|coa|msds|test report|audit|organic)\b/i,
  },
];

export function detectThreadTopics(
  subject?: string | null,
  snippet?: string | null,
): ThreadTopicTag[] {
  const haystack = `${subject || ''} ${snippet || ''}`.trim();
  if (!haystack) return [];
  const tags: ThreadTopicTag[] = [];
  for (const rule of TOPIC_RULES) {
    if (rule.re.test(haystack)) {
      tags.push({ label: rule.label, tone: rule.tone });
    }
  }
  return tags;
}

export function parseRecipientSummary(
  toRaw?: string | null,
  ccRaw?: string | null,
): { primary: string; extraCount: number; allTo: string[]; allCc: string[] } {
  const splitList = (raw?: string | null) =>
    String(raw || '')
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const allTo = splitList(toRaw);
  const allCc = splitList(ccRaw);
  const total = allTo.length + allCc.length;
  const primary = allTo[0] || allCc[0] || '';
  const extraCount = Math.max(0, total - (primary ? 1 : 0));
  return { primary, extraCount, allTo, allCc };
}
