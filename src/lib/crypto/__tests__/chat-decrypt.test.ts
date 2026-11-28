import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { type BundleRow, type FetchBundle, toDeviceBundle } from '../bundle';
import { type DecryptCache, decryptChatRows, resetUnsuccessful } from '../chat-decrypt';
import { b64ToAb } from '../encoding';
import { generateIdentity, generatePreKeys } from '../keys';
import * as messages from '../messages';
import { type CryptoCtx, type MessageRow, buildPayload, encryptOutgoing } from '../messages';
import { IdbSignalStore } from '../store';

async function makeUser(id: string) {
  const store = new IdbSignalStore(`cd-${id}-${Math.random()}`);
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

type Row = MessageRow & { created_at: string; updated_at: string | null };

async function send(from: CryptoCtx, to: string, id: string, text: string, at: string): Promise<Row> {
  const enc = await encryptOutgoing(from, to, id, buildPayload(text));
  return { id, chat_id: 'c1', sender_id: from.userId, created_at: at, updated_at: null, ...enc };
}

describe('decryptChatRows', () => {
  it('розшифровує за created_at, повертає у вихідному порядку, кеш не розшифровує вдруге', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const b = ctxFor(bob, [alice, bob]);

    const m1 = await send(a, 'bob', 'm1', 'перше', '2026-01-01T10:00:00Z');
    const m2 = await send(a, 'bob', 'm2', 'друге', '2026-01-01T10:00:01Z');
    const cache: DecryptCache<Row> = new Map();

    // у списку нові зверху (як віддає UI), а розшифровка має йти від старих до нових
    const spy = vi.spyOn(messages, 'decryptRow');
    const res = await decryptChatRows(b, [m2, m1], cache);
    expect(spy.mock.calls.map((c) => c[1].id)).toEqual(['m1', 'm2']);
    expect(res.rows.map((r) => r.content)).toEqual(['друге', 'перше']);
    expect(res.rows.every((r) => r.e2ee_state === 'ok')).toBe(true);

    spy.mockClear();
    const again = await decryptChatRows(b, [m2, m1], cache);
    expect(spy).not.toHaveBeenCalled();
    expect(again.rows.map((r) => r.content)).toEqual(['друге', 'перше']);
    spy.mockRestore();
  });

  it("нове повідомлення розшифровується без повторної розшифровки старих", async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const b = ctxFor(bob, [alice, bob]);
    const m1 = await send(a, 'bob', 'n1', 'раз', '2026-01-01T10:00:00Z');
    const cache: DecryptCache<Row> = new Map();
    await decryptChatRows(b, [m1], cache);

    const m2 = await send(a, 'bob', 'n2', 'два', '2026-01-01T10:00:05Z');
    const spy = vi.spyOn(messages, 'decryptRow');
    const res = await decryptChatRows(b, [m1, m2], cache);
    expect(spy.mock.calls.map((c) => c[1].id)).toEqual(['n2']);
    expect(res.rows.map((r) => r.content)).toEqual(['раз', 'два']);
    spy.mockRestore();
  });

  it('identity_changed: співрозмовник у changedPeers; після trustNewIdentity + resetUnsuccessful розшифровується', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const b = ctxFor(bob, [alice, bob]);
    const first = await send(ctxFor(alice, [alice, bob]), 'bob', 'k1', 'hi', '2026-01-01T10:00:00Z');
    const cache: DecryptCache<Row> = new Map();
    await decryptChatRows(b, [first], cache);

    // Аліса "перевстановила" застосунок: нова ідентичність
    const alice2 = await makeUser('alice');
    const bad = await send(ctxFor(alice2, [alice2, bob]), 'bob', 'k2', 'я новий', '2026-01-01T10:00:09Z');

    const res = await decryptChatRows(b, [first, bad], cache);
    expect(res.changedPeers).toEqual(['alice']);
    expect(res.rows.find((r) => r.id === 'k2')?.e2ee_state).toBe('identity_changed');

    await bob.store.trustNewIdentity('alice', b64ToAb(alice2.identity.identityKey));
    resetUnsuccessful(cache);
    const after = await decryptChatRows(b, [first, bad], cache);
    expect(after.changedPeers).toEqual([]);
    expect(after.rows.find((r) => r.id === 'k2')?.content).toBe('я новий');
  });

  it('скасований прохід нічого не повертає, але вже розшифроване лишається в кеші', async () => {
    const alice = await makeUser('alice');
    const bob = await makeUser('bob');
    const a = ctxFor(alice, [alice, bob]);
    const b = ctxFor(bob, [alice, bob]);
    const m1 = await send(a, 'bob', 'c1', 'x', '2026-01-01T10:00:00Z');
    const cache: DecryptCache<Row> = new Map();
    const res = await decryptChatRows(b, [m1], cache, () => true);
    expect(res.cancelled).toBe(true);
    expect(res.rows).toEqual([]);
  });
});