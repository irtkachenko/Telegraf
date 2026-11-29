import { describe, expect, it } from 'vitest';
import { callReducer, initialCallState } from '../reducer';

const media = { audio: true, video: false };
const start = callReducer(initialCallState, {
  type: 'start',
  callId: 'c1',
  peerId: 'p1',
  peerName: 'Оля',
  media,
});

describe('callReducer', () => {
  it('вихідний дзвінок: outgoing → connecting → connected', () => {
    expect(start.phase).toBe('outgoing');
    const answered = callReducer(start, { type: 'answered' });
    expect(answered.phase).toBe('connecting');
    const up = callReducer(answered, { type: 'connected', at: 1000 });
    expect(up.phase).toBe('connected');
    expect(up.connectedAt).toBe(1000);
  });

  it('вхідний дзвінок: incoming → connecting; ім’я підтягується лише для свого callId', () => {
    const inc = callReducer(initialCallState, {
      type: 'incoming',
      callId: 'c2',
      peerId: 'p2',
      media,
    });
    expect(inc.phase).toBe('incoming');
    expect(callReducer(inc, { type: 'peerName', callId: 'other', name: 'X' }).peerName).toBeNull();
    expect(callReducer(inc, { type: 'peerName', callId: 'c2', name: 'Богдан' }).peerName).toBe(
      'Богдан',
    );
    expect(callReducer(inc, { type: 'accepted' }).phase).toBe('connecting');
  });

  it('не можна почати/приняти другий дзвінок, поки є перший', () => {
    expect(
      callReducer(start, { type: 'start', callId: 'c3', peerId: 'p3', peerName: null, media }),
    ).toBe(start);
    expect(callReducer(start, { type: 'incoming', callId: 'c4', peerId: 'p4', media })).toBe(start);
  });

  it('невалідні переходи ігноруються', () => {
    expect(callReducer(start, { type: 'accepted' })).toBe(start);
    expect(callReducer(start, { type: 'connected', at: 1 })).toBe(start);
    expect(callReducer(initialCallState, { type: 'answered' })).toBe(initialCallState);
  });

  it('завершення повертає в idle і зберігає причину, яку можна прибрати', () => {
    const ended = callReducer(start, { type: 'end', reason: 'busy' });
    expect(ended.phase).toBe('idle');
    expect(ended.endedReason).toBe('busy');
    expect(callReducer(ended, { type: 'dismissNotice' }).endedReason).toBeNull();
    expect(callReducer(start, { type: 'end', reason: null }).endedReason).toBeNull();
  });

  it('новий дзвінок скидає стару причину завершення', () => {
    const ended = callReducer(start, { type: 'end', reason: 'timeout' });
    const next = callReducer(ended, {
      type: 'start',
      callId: 'c5',
      peerId: 'p5',
      peerName: null,
      media,
    });
    expect(next.endedReason).toBeNull();
  });

  it('mute працює лише під час дзвінка', () => {
    expect(callReducer(initialCallState, { type: 'mute', muted: true }).muted).toBe(false);
    expect(callReducer(start, { type: 'mute', muted: true }).muted).toBe(true);
  });
});
