import { describe, expect, it } from 'vitest';
import { buildPayload, REPLY_QUOTE_MAX } from '../messages';

describe('buildPayload', () => {
  it('додає цитату реплая й обрізає її', () => {
    const p = buildPayload('привіт', undefined, {
      reply: { id: 'a', text: 'x'.repeat(REPLY_QUOTE_MAX + 50), sid: 'u1' },
      fwd: { name: 'Оля' },
    });
    expect(p.reply?.text).toHaveLength(REPLY_QUOTE_MAX);
    expect(p.fwd?.name).toBe('Оля');
  });

  it('без реплая й пересилання payload лишається мінімальним', () => {
    expect(buildPayload('hi')).toEqual({ v: 1, text: 'hi' });
  });
});
