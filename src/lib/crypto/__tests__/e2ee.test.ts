import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { type BundleRow, type FetchBundle, toDeviceBundle } from '../bundle';
import { b64ToAb } from '../encoding';
import { generateIdentity, generatePreKeys } from '../keys';
import { decryptFrom, encryptFor, MSG_TYPE_PREKEY, MSG_TYPE_WHISPER } from '../session';
import { IdbSignalStore } from '../store';

async function makeUser(id: string) {
  const store = new IdbSignalStore(`test-${id}-${Math.random()}`);
  const identity = await generateIdentity(store);
  const preKeys = await generatePreKeys(store, 5);
  return { id, store, identity, preKeys };
}
type User = Awaited<ReturnType<typeof makeUser>>;

/** Імітація RPC fetch_prekey_bundle: видає і "спалює" один one-time prekey. */
function fakeServer(users: User[]): FetchBundle {
  return async (userId) => {
    const u = users.find((x) => x.id === userId);
    if (!u) return null;
    const otk = u.preKeys.shift() ?? null;
    const row: BundleRow = {
      registration_id: u.identity.registrationId,
      identity_key: u.identity.identityKey,
      signed_prekey_id: u.identity.signedPreKeyId,
      signed_prekey: u.identity.signedPreKey,
      signed_prekey_signature: u.identity.signedPreKeySignature,
      one_time_prekey: otk ? { key_id: otk.keyId, public_key: otk.publicKey } : null,
    };
    return toDeviceBundle(row);
  };
}

describe('E2EE (X3DH + Double Ratchet)', () => {
  it('перше повідомлення: prekey-тип, розшифровується, у шифротексті немає plaintext', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const fetchBundle = fakeServer([alice, bob]);

    const out = await encryptFor(alice.store, 'bob', 'привіт, Бобе', fetchBundle);
    expect(out.type).toBe(MSG_TYPE_PREKEY);
    expect(atob(out.ciphertext)).not.toContain('Бобе');

    const text = await decryptFrom(bob.store, 'alice', out.ciphertext, out.type);
    expect(text).toBe('привіт, Бобе');
  });

  it('відповідь і подальший обмін: звичайний тип, ratchet рухається', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const fetchBundle = fakeServer([alice, bob]);

    const m1 = await encryptFor(alice.store, 'bob', 'один', fetchBundle);
    await decryptFrom(bob.store, 'alice', m1.ciphertext, m1.type);

    const r1 = await encryptFor(bob.store, 'alice', 'відповідь', fetchBundle);
    expect(r1.type).toBe(MSG_TYPE_WHISPER);
    expect(await decryptFrom(alice.store, 'bob', r1.ciphertext, r1.type)).toBe('відповідь');

    const m2 = await encryptFor(alice.store, 'bob', 'два', fetchBundle);
    expect(await decryptFrom(bob.store, 'alice', m2.ciphertext, m2.type)).toBe('два');
  });

  it('повідомлення в іншому порядку розшифровуються', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const fetchBundle = fakeServer([alice, bob]);

    const m0 = await encryptFor(alice.store, 'bob', 'нульове', fetchBundle);
    await decryptFrom(bob.store, 'alice', m0.ciphertext, m0.type);
    const m1 = await encryptFor(alice.store, 'bob', 'перше', fetchBundle);
    const m2 = await encryptFor(alice.store, 'bob', 'друге', fetchBundle);

    expect(await decryptFrom(bob.store, 'alice', m2.ciphertext, m2.type)).toBe('друге');
    expect(await decryptFrom(bob.store, 'alice', m1.ciphertext, m1.type)).toBe('перше');
  });

  it('пошкоджений шифротекст і повторна розшифровка відхиляються', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const fetchBundle = fakeServer([alice, bob]);

    const m0 = await encryptFor(alice.store, 'bob', 'x', fetchBundle);
    await decryptFrom(bob.store, 'alice', m0.ciphertext, m0.type);
    const m1 = await encryptFor(alice.store, 'bob', 'секрет', fetchBundle);

    const bytes = atob(m1.ciphertext).split('');
    bytes[bytes.length - 3] = String.fromCharCode(bytes[bytes.length - 3].charCodeAt(0) ^ 0xff);
    const tampered = btoa(bytes.join(''));
    await expect(decryptFrom(bob.store, 'alice', tampered, m1.type)).rejects.toThrow();

    expect(await decryptFrom(bob.store, 'alice', m1.ciphertext, m1.type)).toBe('секрет');
    // той самий шифротекст вдруге розшифрувати не можна — тому потрібен локальний кеш plaintext
    await expect(decryptFrom(bob.store, 'alice', m1.ciphertext, m1.type)).rejects.toThrow();
  });

  it('зміна ідентичності співрозмовника блокується до підтвердження', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const fetchBundle = fakeServer([alice, bob]);

    const m1 = await encryptFor(alice.store, 'bob', 'hi', fetchBundle);
    await decryptFrom(bob.store, 'alice', m1.ciphertext, m1.type);

    // Аліса "перевстановила" застосунок: нова ідентичність, ті самі userId
    const alice2 = await makeUser('alice');
    const m2 = await encryptFor(alice2.store, 'bob', 'я новий', fakeServer([alice2, bob]));
    await expect(decryptFrom(bob.store, 'alice', m2.ciphertext, m2.type)).rejects.toMatchObject({
      code: 'IDENTITY_CHANGED',
    });

    // після свідомого підтвердження нового ключа те саме повідомлення розшифровується
    await bob.store.trustNewIdentity('alice', b64ToAb(alice2.identity.identityKey));
    expect(await decryptFrom(bob.store, 'alice', m2.ciphertext, m2.type)).toBe('я новий');
  });

  it('відправка до співрозмовника зі зміненим ключем блокується', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    await encryptFor(alice.store, 'bob', 'hi', fakeServer([alice, bob]));

    // Боб "перевстановив" застосунок, але в Аліси ще немає сесії -> новий bundle з новим ключем
    const alice2 = await makeUser('alice');
    const bob2 = await makeUser('bob');
    await alice2.store.saveIdentity('bob.1', b64ToAb(bob.identity.identityKey));
    await expect(
      encryptFor(alice2.store, 'bob', 'hi', fakeServer([alice2, bob2])),
    ).rejects.toMatchObject({ code: 'IDENTITY_CHANGED' });
  });
});
