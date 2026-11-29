export { formatBytes } from './format';
export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(' ');
}

export function formatTimestamp(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}


/**
 * Formats a Unix-millis timestamp as a relative PT-BR string.
 *
 * @param includePrefix - When true (default), prefixes with "há": "há 2m", "há 1h".
 *                        When false, returns compact form: "2m", "1h".
 *
 * Examples (prefix=true):  "agora", "há 2m", "há 1h", "há 3d", "há 2sem", "há 1mês"
 * Examples (prefix=false): "agora", "2m", "1h", "3d", "2sem", "1 mês"
 */
export function formatRelativeTime(timestampMs: number, includePrefix = true): string {
  if (!timestampMs) return '';
  const delta = Date.now() - timestampMs;
  if (delta < 60_000) return 'agora';

  const prefix = includePrefix ? 'há ' : '';

  const minutes = Math.floor(delta / 60_000);
  if (minutes < 60) return `${prefix}${minutes}m`;

  const hours = Math.floor(delta / 3_600_000);
  if (hours < 24) return `${prefix}${hours}h`;

  const days = Math.floor(delta / 86_400_000);
  if (days < 7) return `${prefix}${days}d`;
  if (days < 30) return `${prefix}${Math.floor(days / 7)}sem`;

  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? `${prefix}1 mês` : `${prefix}${months} meses`;

  const years = Math.floor(months / 12);
  return years === 1 ? `${prefix}1 ano` : `${prefix}${years} anos`;
}
