import { describe, expect, it } from 'vitest';
import { resolveSendMode, type SendMode } from './ChatInput';
import type { CryptoCtx } from '@/lib/crypto/messages';

describe('resolveSendMode', () => {
  const ctx = {} as CryptoCtx;
  const recipientId = 'recipient-1';

  const mode = (params: Partial<{
    e2eeEnabled: boolean;
    ctx: CryptoCtx | null | undefined;
    recipientId: string | null | undefined;
    blocked: boolean;
  }>): SendMode =>
    resolveSendMode({
      e2eeEnabled: params.e2eeEnabled ?? false,
      ctx: params.ctx ?? null,
      recipientId: params.recipientId ?? null,
      blocked: params.blocked ?? false,
    });

  it('E2EE вимкнено — завжди plain (регресія)', () => {
    expect(mode({ e2eeEnabled: false })).toBe('plain');
    expect(mode({ e2eeEnabled: false, ctx, recipientId })).toBe('plain');
    expect(mode({ e2eeEnabled: false, blocked: true })).toBe('plain');
  });

  it('E2EE увімкнено, але ключі ще не готові (ctx відсутній) — wait', () => {
    expect(mode({ e2eeEnabled: true, ctx: null })).toBe('wait');
  });

  it('E2EE увімкнено, але немає одержувача — wait', () => {
    expect(mode({ e2eeEnabled: true, ctx, recipientId: null })).toBe('wait');
    expect(mode({ e2eeEnabled: true, ctx, recipientId: undefined })).toBe('wait');
  });

  it('E2EE увімкнено, все готово і не заблоковано — encrypted', () => {
    expect(mode({ e2eeEnabled: true, ctx, recipientId, blocked: false })).toBe(
      'encrypted',
    );
  });

  it('E2EE увімкнено і ключ не довірено — blocked', () => {
    expect(mode({ e2eeEnabled: true, ctx, recipientId, blocked: true })).toBe(
      'blocked',
    );
  });

  it('E2EE увімкнено — ніколи plain (усі комбінації)', () => {
    const combinations = [
      { ctx: null, recipientId: null, blocked: false },
      { ctx: null, recipientId, blocked: false },
      { ctx, recipientId: null, blocked: false },
      { ctx, recipientId, blocked: false },
      { ctx: null, recipientId: null, blocked: true },
      { ctx: null, recipientId, blocked: true },
      { ctx, recipientId: null, blocked: true },
      { ctx, recipientId, blocked: true },
    ];
    for (const c of combinations) {
      expect(
        resolveSendMode({
          e2eeEnabled: true,
          ctx: c.ctx as never,
          recipientId: c.recipientId,
          blocked: c.blocked,
        }),
      ).not.toBe('plain');
    }
  });
});
