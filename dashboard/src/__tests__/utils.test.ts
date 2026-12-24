import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  formatNumber,
  formatPercent,
  formatDuration,
  cn,
  clamp,
  getStatusColor,
  formatShare,
  formatRelativeTime,
  parseTimestamp,
} from '../utils';

describe('formatNumber', () => {
  it('formats thousands with commas', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
  });

  it('handles zero', () => {
    expect(formatNumber(0)).toBe('0');
  });
});

describe('formatPercent', () => {
  it('formats with default 1 decimal', () => {
    expect(formatPercent(42.567)).toBe('42.6%');
  });

  it('respects custom decimals', () => {
    expect(formatPercent(42.567, 2)).toBe('42.57%');
  });

  it('handles negative values', () => {
    expect(formatPercent(-3.2)).toBe('-3.2%');
  });
});

describe('formatDuration', () => {
  it('formats seconds', () => {
    expect(formatDuration(45)).toBe('45s');
  });

  it('formats minutes and seconds', () => {
    expect(formatDuration(125)).toBe('2m 5s');
  });

  it('formats hours and minutes', () => {
    expect(formatDuration(3725)).toBe('1h 2m');
  });
});

describe('cn', () => {
  it('joins truthy class names', () => {
    expect(cn('a', 'b', 'c')).toBe('a b c');
  });

  it('filters out falsy values', () => {
    expect(cn('a', false, null, undefined, 'b')).toBe('a b');
  });

  it('returns empty string when all falsy', () => {
    expect(cn(false, null, undefined)).toBe('');
  });
});

describe('clamp', () => {
  it('returns min when value is below range', () => {
    expect(clamp(-5, 0, 10)).toBe(0);
  });

  it('returns max when value is above range', () => {
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it('returns value when within range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
  });
});

describe('getStatusColor', () => {
  it('returns green for success', () => {
    expect(getStatusColor('success')).toContain('emerald');
  });

  it('returns red for failed', () => {
    expect(getStatusColor('failed')).toContain('red');
  });

  it('returns blue for running', () => {
    expect(getStatusColor('running')).toContain('blue');
  });
});

describe('formatShare', () => {
  it.each([
    [0, 0, 1, '—'],
    [0, 10, 1, '0.0%'],
    [1, 3, 1, '33.3%'],
    [77, 78, 1, '98.7%'],
    [1999, 2000, 0, '>99%'],
    [9999, 10000, 1, '>99.9%'],
    [1, 10000, 1, '<0.1%'],
    [10, 10, 1, '100.0%'],
    [12, 10, 0, '120%'],
  ])('%s of %s with %s decimals is %s', (part, total, decimals, expected) => {
    expect(formatShare(part, total, decimals)).toBe(expected);
  });
});

describe('timestamps', () => {
  // In UTC, reading a zoneless timestamp as local time gives the right answer by accident
  beforeEach(() => { vi.stubEnv('TZ', 'America/Toronto'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('reads warehouse timestamps without a zone as UTC', () => {
    for (const value of ['2026-12-23T18:00:00', '2026-12-23 18:00:00', '2026-12-23 18:00:00.000', '2026-12-23T18:00:00Z', '2026-12-23T13:00:00-05:00']) {
      expect(parseTimestamp(value).toISOString()).toBe('2026-12-23T18:00:00.000Z');
    }
  });

  it('shows elapsed time for a zoneless UTC timestamp', () => {
    const fiveHoursAgo = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 19);
    expect(formatRelativeTime(fiveHoursAgo)).toBe('5h ago');
  });

  it('includes the year for a previous year only', () => {
    const year = new Date().getFullYear();
    expect(formatRelativeTime(`${year - 2}-06-15T12:00:00Z`)).toBe(`Jun 15, ${year - 2}`);
  });
});
