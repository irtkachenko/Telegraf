import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { decryptFile, encryptFile } from '../attachments';
import { type BundleRow, type FetchBundle, toDeviceBundle } from '../bundle';
import { b64ToAb } from '../encoding';
import { generateIdentity, generatePreKeys } from '../keys';
import {
  buildPayload,
  type CryptoCtx,
  decryptRow,
  encryptOutgoing,
  type MessageRow,
} from '../messages';
import { safetyNumber } from '../safety-number';
import { IdbSignalStore } from '../store';

async function makeUser(id: string) {
  const store = new IdbSignalStore(`msg-${id}-${Math.random()}`);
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

async function send(from: CryptoCtx, to: string, id: string, text: string): Promise<MessageRow> {
  const enc = await encryptOutgoing(from, to, id, buildPayload(text));
  return { id, chat_id: 'c1', sender_id: from.userId, ...enc };
}

describe('шар повідомлень', () => {
  it('отримувач розшифровує, відправник бачить своє з кешу, дубль-виклики безпечні', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const b = ctxFor(bob, [alice, bob]);

    const row = await send(a, 'bob', 'm-1', 'привіт');
    expect(row.content).toBeNull();
    expect(row.ciphertext).not.toContain('привіт');

    // fetch + realtime одночасно: ratchet не має зламатись
    const [v1, v2] = await Promise.all([decryptRow(b, row), decryptRow(b, row)]);
    expect(v1.payload?.text).toBe('привіт');
    expect(v2.payload?.text).toBe('привіт');

    // після "перезавантаження": шифротекст вдруге розшифрувати не можна, але кеш віддає текст
    const again = await decryptRow(b, row);
    expect(again.state).toBe('ok');
    expect(again.payload?.text).toBe('привіт');

    // відправник читає своє повідомлення з локального кешу
    const own = await decryptRow(a, row);
    expect(own.state).toBe('ok');
    expect(own.payload?.text).toBe('привіт');
  });

  it('власне повідомлення без кешу позначається unavailable; старі plaintext-рядки читаються', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const row = await send(a, 'bob', 'm-2', 'x');

    const fresh = ctxFor({ ...alice, id: 'alice-other-browser' }, [alice, bob]);
    const asOwner = await decryptRow({ ...fresh, userId: 'alice' }, { ...row, id: 'no-cache-id' });
    expect(asOwner.state).toBe('unavailable');

    const legacy = await decryptRow(a, {
      id: 'old',
      chat_id: 'c1',
      sender_id: 'bob',
      content: 'старе',
      is_encrypted: false,
      ciphertext: null,
      e2ee_type: null,
    });
    expect(legacy.state).toBe('plain');
    expect(legacy.payload?.text).toBe('старе');
  });

  it('чужий ключ: повідомлення позначається identity_changed', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const b = ctxFor(bob, [alice, bob]);
    await decryptRow(b, await send(ctxFor(alice, [alice, bob]), 'bob', 'm-3', 'ok'));

    const alice2 = await makeUser('alice');
    const bad = await send(ctxFor(alice2, [alice2, bob]), 'bob', 'm-4', 'я самозванець');
    expect((await decryptRow(b, bad)).state).toBe('identity_changed');
  });
});

describe('вкладення', () => {
  it('шифрується і розшифровується; підміна шифротексту виявляється', async () => {
    const file = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'image/png' });
    const enc = await encryptFile(file);
    expect(enc.blob.type).toBe('application/octet-stream');

    const ct = await enc.blob.arrayBuffer();
    const plain = await decryptFile(ct, enc);
    expect(Array.from(new Uint8Array(await plain.arrayBuffer()))).toEqual([1, 2, 3, 4, 5]);
    expect(plain.type).toBe('image/png');

    const bad = new Uint8Array(ct.slice(0));
    bad[0] ^= 0xff;
    await expect(decryptFile(bad.buffer as ArrayBuffer, enc)).rejects.toThrow();
  });
});

describe('safety number', () => {
  it('однаковий у обох сторін і змінюється разом із ключем', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const ak = b64ToAb(alice.identity.identityKey);
    const bk = b64ToAb(bob.identity.identityKey);

    const n1 = await safetyNumber('alice', ak, 'bob', bk);
    const n2 = await safetyNumber('bob', bk, 'alice', ak);
    expect(n1).toBe(n2);
    expect(n1.split(' ')).toHaveLength(12);

    const other = await makeUser('bob');
    expect(await safetyNumber('alice', ak, 'bob', b64ToAb(other.identity.identityKey))).not.toBe(
      n1,
    );
  });
});
