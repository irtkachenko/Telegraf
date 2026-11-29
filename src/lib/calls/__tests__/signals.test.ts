import { describe, expect, it } from 'vitest';
import { type BundleRow, type FetchBundle, toDeviceBundle } from '@/lib/crypto/bundle';
import { generateIdentity, generatePreKeys } from '@/lib/crypto/keys';
import type { CryptoCtx } from '@/lib/crypto/messages';
import { IdbSignalStore } from '@/lib/crypto/store';
import { decryptSignal, decryptSignalCached, encryptSignal } from '../signals';
import type { SignalPayload } from '../types';

async function makeUser(id: string) {
  const store = new IdbSignalStore(`call-${id}-${Math.random()}`);
  const identity = await generateIdentity(store);
  const preKeys = await generatePreKeys(store, 5);
  return { id, store, identity, preKeys };
}
type User = Awaited<ReturnType<typeof makeUser>>;

function ctxFor(u: User, all: User[]): CryptoCtx {
  const fetchBundle: FetchBundle = async (userId) => {
    const t = all.find((x) => x.id === userId);
    if (!t) return null;
    const otk = t.preKeys.shift() ?? null;
    const row: BundleRow = {
      registration_id: t.identity.registrationId,
      identity_key: t.identity.identityKey,
      signed_prekey_id: t.identity.signedPreKeyId,
      signed_prekey: t.identity.signedPreKey,
      signed_prekey_signature: t.identity.signedPreKeySignature,
      one_time_prekey: otk ? { key_id: otk.keyId, public_key: otk.publicKey } : null,
    };
    return toDeviceBundle(row);
  };
  return { userId: u.id, store: u.store, fetchBundle };
}

const payload: SignalPayload = {
  v: 1,
  callId: 'call-1',
  media: { audio: true, video: false },
  sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n',
};

describe('сигнали дзвінка', () => {
  it('шифрується та розшифровується; SDP не видно в шифротексті', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const b = ctxFor(bob, [alice, bob]);

    const enc = await encryptSignal(a, 'bob', payload);
    expect(atob(enc.ciphertext)).not.toContain('v=0');

    const res = await decryptSignal(b, 'alice', enc);
    expect(res).toEqual({ ok: true, payload });
  });

  it('повторна обробка того самого сигналу бере результат із кешу', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const b = ctxFor(bob, [alice, bob]);

    const enc = await encryptSignal(a, 'bob', payload);
    const row = { id: 'sig-1', from_user: 'alice', ...enc };

    const first = await decryptSignalCached(b, row);
    const second = await decryptSignalCached(b, row); // без кешу ratchet не дав би розшифрувати вдруге
    expect(first.ok).toBe(true);
    expect(second).toEqual(first);
  });

  it('пошкоджений шифротекст дає failed, а не виняток', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const b = ctxFor(bob, [alice, bob]);

    const enc = await encryptSignal(a, 'bob', payload);
    const broken = { ...enc, ciphertext: btoa('broken-ciphertext') };
    const res = await decryptSignal(b, 'alice', broken);
    expect(res.ok).toBe(false);
  });
});
