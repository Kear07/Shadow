import { describe, it, expect, vi, afterEach } from 'vitest';
import { cn, formatTimestamp, formatBytes, formatRelativeTime } from '@/lib/utils';

// ─── cn ──────────────────────────────────────────────────────────────────────

describe('cn', () => {
  it('joins multiple class strings', () => {
    expect(cn('foo', 'bar', 'baz')).toBe('foo bar baz');
  });

  it('filters out undefined', () => {
    expect(cn('foo', undefined, 'bar')).toBe('foo bar');
  });

  it('filters out null', () => {
    expect(cn('foo', null, 'bar')).toBe('foo bar');
  });

  it('filters out false', () => {
    expect(cn('foo', false, 'bar')).toBe('foo bar');
  });

  it('filters out empty string', () => {
    expect(cn('foo', '', 'bar')).toBe('foo bar');
  });

  it('returns empty string when no valid classes', () => {
    expect(cn(undefined, null, false)).toBe('');
  });

  it('returns empty string with no arguments', () => {
    expect(cn()).toBe('');
  });

  it('handles single class', () => {
    expect(cn('only')).toBe('only');
  });

  it('handles mixed falsy values', () => {
    expect(cn(false, 'a', null, 'b', undefined, '', 'c')).toBe('a b c');
  });
});

// ─── formatTimestamp ─────────────────────────────────────────────────────────

describe('formatTimestamp', () => {
  it('formats a Date object to HH:MM', () => {
    // Use a fixed date — formatTimestamp uses pt-BR locale
    const date = new Date('2024-06-15T14:30:00Z');
    const result = formatTimestamp(date);
    // Should be HH:MM format (exact value depends on timezone)
    expect(result).toMatch(/^\d{2}:\d{2}$/);
  });

  it('formats a date string to HH:MM', () => {
    const result = formatTimestamp('2024-06-15T08:05:00Z');
    expect(result).toMatch(/^\d{2}:\d{2}$/);
  });

  it('handles midnight correctly', () => {
    const date = new Date('2024-01-01T03:00:00Z'); // midnight BRT
    const result = formatTimestamp(date);
    expect(result).toMatch(/^\d{2}:\d{2}$/);
  });

  it('accepts ISO string', () => {
    const result = formatTimestamp('2024-12-25T23:59:59.999Z');
    expect(result).toMatch(/^\d{2}:\d{2}$/);
  });
});

// ─── formatBytes ─────────────────────────────────────────────────────────────

describe('formatBytes', () => {
  it('formats bytes under 1024 as B', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1)).toBe('1 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('formats kilobytes', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(10240)).toBe('10.0 KB');
    expect(formatBytes(1024 * 1024 - 1)).toBe('1024.0 KB');
  });

  it('formats megabytes', () => {
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.5 MB');
    expect(formatBytes(1024 * 1024 * 100)).toBe('100.0 MB');
  });

  it('formats large megabytes', () => {
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1024.0 MB');
  });
});

// ─── formatRelativeTime ──────────────────────────────────────────────────────

describe('formatRelativeTime', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const NOW = 1_700_000_000_000; // fixed reference point

  function mockNow() {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
  }

  it('returns empty string for 0 timestamp', () => {
    expect(formatRelativeTime(0)).toBe('');
  });

  it('returns empty string for falsy input', () => {
     
    expect(formatRelativeTime(null as any)).toBe('');
     
    expect(formatRelativeTime(undefined as any)).toBe('');
  });

  it('returns "agora" for less than 60 seconds ago', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 0)).toBe('agora');
    expect(formatRelativeTime(NOW - 30_000)).toBe('agora');
    expect(formatRelativeTime(NOW - 59_999)).toBe('agora');
  });

  it('returns minutes for 1-59 minutes ago', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 60_000)).toBe('há 1m');
    expect(formatRelativeTime(NOW - 5 * 60_000)).toBe('há 5m');
    expect(formatRelativeTime(NOW - 59 * 60_000)).toBe('há 59m');
  });

  it('returns hours for 1-23 hours ago', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 3_600_000)).toBe('há 1h');
    expect(formatRelativeTime(NOW - 12 * 3_600_000)).toBe('há 12h');
    expect(formatRelativeTime(NOW - 23 * 3_600_000)).toBe('há 23h');
  });

  it('returns days for 1-6 days ago', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 86_400_000)).toBe('há 1d');
    expect(formatRelativeTime(NOW - 3 * 86_400_000)).toBe('há 3d');
    expect(formatRelativeTime(NOW - 6 * 86_400_000)).toBe('há 6d');
  });

  it('returns weeks for 7-29 days ago', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 7 * 86_400_000)).toBe('há 1sem');
    expect(formatRelativeTime(NOW - 14 * 86_400_000)).toBe('há 2sem');
    expect(formatRelativeTime(NOW - 28 * 86_400_000)).toBe('há 4sem');
  });

  it('returns months for 30-364 days ago', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 30 * 86_400_000)).toBe('há 1 mês');
    expect(formatRelativeTime(NOW - 60 * 86_400_000)).toBe('há 2 meses');
    expect(formatRelativeTime(NOW - 180 * 86_400_000)).toBe('há 6 meses');
    expect(formatRelativeTime(NOW - 330 * 86_400_000)).toBe('há 11 meses');
  });

  it('returns years for 12+ months ago', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 365 * 86_400_000)).toBe('há 1 ano');
    expect(formatRelativeTime(NOW - 730 * 86_400_000)).toBe('há 2 anos');
    expect(formatRelativeTime(NOW - 1095 * 86_400_000)).toBe('há 3 anos');
  });

  it('handles future timestamps gracefully (returns "agora")', () => {
    mockNow();
    // Future timestamp → delta < 0 < 60_000 → "agora"
    expect(formatRelativeTime(NOW + 10_000)).toBe('agora');
  });

  // ─── includePrefix=false (compact mode) ────────────────────────────────────

  it('returns compact form without "há" prefix when includePrefix is false', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 5 * 60_000, false)).toBe('5m');
    expect(formatRelativeTime(NOW - 3_600_000, false)).toBe('1h');
    expect(formatRelativeTime(NOW - 3 * 86_400_000, false)).toBe('3d');
    expect(formatRelativeTime(NOW - 14 * 86_400_000, false)).toBe('2sem');
    expect(formatRelativeTime(NOW - 60 * 86_400_000, false)).toBe('2 meses');
    expect(formatRelativeTime(NOW - 365 * 86_400_000, false)).toBe('1 ano');
  });

  it('still returns "agora" without prefix (no "há" needed)', () => {
    mockNow();
    expect(formatRelativeTime(NOW - 30_000, false)).toBe('agora');
  });
});
