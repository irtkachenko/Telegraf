import { describe, expect, it } from 'vitest';
import { isAllowedPushEndpoint, parseSubscriptionBody } from '../push-endpoint';

const keys = {
  p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u',
  auth: 'tBHItJI5svbpez7KI4CCXB',
};

describe('isAllowedPushEndpoint', () => {
  it('приймає справжні push-сервіси', () => {
    for (const u of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/QAbc',
      'https://wns2-par02p.notify.windows.com/w/?token=x',
    ]) {
      expect(isAllowedPushEndpoint(u)).toBe(true);
    }
  });

  it('відхиляє сторонні/небезпечні адреси (SSRF)', () => {
    for (const u of [
      'http://fcm.googleapis.com/x',
      'https://evil.example.com/x',
      'https://fcm.googleapis.com.evil.com/x',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'ftp://fcm.googleapis.com/x',
      'not a url',
      '',
      null,
      42,
    ]) {
      expect(isAllowedPushEndpoint(u as unknown)).toBe(false);
    }
  });
});

describe('parseSubscriptionBody', () => {
  const ok = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', expirationTime: null, keys };

  it('розуміє обидва формати: {subscription} і «голий» toJSON()', () => {
    expect(parseSubscriptionBody({ subscription: ok })?.endpoint).toBe(ok.endpoint);
    expect(parseSubscriptionBody(ok)?.endpoint).toBe(ok.endpoint);
  });

  it('залишає лише відомі поля', () => {
    const r = parseSubscriptionBody({ ...ok, evil: '<script>', keys: { ...keys, x: 1 } });
    expect(Object.keys(r ?? {}).sort()).toEqual(['endpoint', 'expirationTime', 'keys']);
    expect(Object.keys(r?.keys ?? {}).sort()).toEqual(['auth', 'p256dh']);
  });

  it('відхиляє некоректні дані', () => {
    expect(parseSubscriptionBody(null)).toBeNull();
    expect(parseSubscriptionBody({})).toBeNull();
    expect(parseSubscriptionBody({ ...ok, keys: {} })).toBeNull();
    expect(parseSubscriptionBody({ ...ok, keys: { p256dh: '!!', auth: '!!' } })).toBeNull();
    expect(parseSubscriptionBody({ ...ok, endpoint: 'https://evil.example.com/x' })).toBeNull();
  });
});
