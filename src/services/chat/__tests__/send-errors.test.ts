import { describe, expect, it, vi } from 'vitest';
import {
  describeSendError,
  isRetryableSendError,
  SendTimeoutError,
  withTimeout,
} from '../send-errors';

describe('send-errors', () => {
  it('мережа, тайм-аут і 5xx повторюються; доступ і валідація ні', () => {
    expect(isRetryableSendError(new SendTimeoutError())).toBe(true);
    expect(isRetryableSendError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryableSendError({ status: 503, message: 'x' })).toBe(true);
    expect(isRetryableSendError({ code: '42501', message: 'Forbidden' })).toBe(false);
    expect(
      isRetryableSendError({ statusCode: '403', message: 'new row violates row-level security policy' }),
    ).toBe(false);
  });

  it('пояснює помилку зрозумілою мовою', () => {
    expect(describeSendError({ message: 'new row violates row-level security policy' })).toMatch(
      /доступу/,
    );
    expect(describeSendError({ status: 413, message: 'Payload too large' })).toMatch(/завеликий/);
    expect(describeSendError(new SendTimeoutError())).toMatch(/не відповідає/);
  });

  it('withTimeout обриває «завислий» запит', async () => {
    vi.useFakeTimers();
    const p = withTimeout(new Promise(() => {}), 1000);
    const check = expect(p).rejects.toBeInstanceOf(SendTimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await check;
    vi.useRealTimers();
  });
});
