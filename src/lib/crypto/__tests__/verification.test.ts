import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abToB64 } from '../encoding';
import { safetyNumber } from '../safety-number';
import {
  clearVerifiedKey,
  getVerifiedKey,
  setVerifiedKey,
  verificationStatus,
} from '../verification';

const rnd = () => crypto.getRandomValues(new Uint8Array(33)).buffer as ArrayBuffer;

describe('номер безпеки', () => {
  it('без підміни: у обох сторін однаковий номер', async () => {
    const a = rnd();
    const b = rnd();
    expect(await safetyNumber('alice', a, 'bob', b)).toBe(await safetyNumber('bob', b, 'alice', a));
  });

  it('при підміні сервером (MITM) номери різні', async () => {
    const a = rnd();
    const b = rnd();
    const m1 = rnd(); // ключ сервера, який Олена вважає ключем Богдана
    const m2 = rnd(); // ключ сервера, який Богдан вважає ключем Олени
    const seenByAlice = await safetyNumber('alice', a, 'bob', m1);
    const seenByBob = await safetyNumber('bob', b, 'alice', m2);
    expect(seenByAlice).not.toBe(seenByBob);
  });
});

describe('позначка «перевірено»', () => {
  it('unverified → verified → changed, коли ключ змінився', async () => {
    const key = rnd();
    expect(verificationStatus(await getVerifiedKey('me', 'p1'), key)).toBe('unverified');

    await setVerifiedKey('me', 'p1', key);
    expect(verificationStatus(await getVerifiedKey('me', 'p1'), key)).toBe('verified');

    expect(verificationStatus(await getVerifiedKey('me', 'p1'), rnd())).toBe('changed');

    await clearVerifiedKey('me', 'p1');
    expect(verificationStatus(await getVerifiedKey('me', 'p1'), key)).toBe('unverified');
  });

  it('позначка окремо для кожного користувача та співрозмовника', async () => {
    const key = rnd();
    await setVerifiedKey('me', 'p2', key);
    expect(await getVerifiedKey('me', 'p3')).toBeUndefined();
    expect(await getVerifiedKey('other', 'p2')).toBeUndefined();
    expect(await getVerifiedKey('me', 'p2')).toBe(abToB64(key));
  });
});