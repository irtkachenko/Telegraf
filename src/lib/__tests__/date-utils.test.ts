import { describe, expect, it } from 'vitest';
import { formatDayLabel, formatMessageTime, isDifferentDay } from '../date-utils';

describe('date-utils', () => {
  it('підписи днів українською', () => {
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 3600 * 1000);
    expect(formatDayLabel(now)).toBe('Сьогодні');
    expect(formatDayLabel(yesterday)).toBe('Вчора');
    expect(formatDayLabel(new Date(2020, 10, 12))).toBe('12 листопада 2020');
  });

  it('час HH:mm і зміна дня', () => {
    expect(formatMessageTime(new Date(2026, 0, 1, 9, 5))).toBe('09:05');
    expect(isDifferentDay(new Date(2026, 0, 1, 23, 59), new Date(2026, 0, 2, 0, 1))).toBe(true);
    expect(isDifferentDay(new Date(2026, 0, 1, 1), new Date(2026, 0, 1, 22))).toBe(false);
  });
});
