import DOMPurify from 'dompurify';

export function sanitizeHtml(raw?: string | null): string {
  return DOMPurify.sanitize(String(raw || ''), {
    ALLOWED_TAGS: [
      'p',
      'br',
      'div',
      'span',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'ul',
      'ol',
      'li',
      'a',
      'blockquote',
      'h1',
      'h2',
      'h3',
      'h4',
      'font',
      'hr',
    ],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'style', 'color'],
    ALLOW_DATA_ATTR: false,
  });
}
