export function formatDate(val?: string | Date | null, fallback = '—'): string {
  if (!val) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    const pureDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (pureDate) {
      return `${pureDate[3]}/${pureDate[2]}/${pureDate[1]}`;
    }
  }
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return fallback;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTime(val?: string | Date | null, fallback = '—'): string {
  if (!val) return fallback;
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return fallback;
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${formatDate(d, fallback)} ${hh}:${min}`;
}
