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
