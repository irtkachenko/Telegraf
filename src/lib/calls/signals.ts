import { E2EEError } from '@/lib/crypto/encoding';
import type { CryptoCtx } from '@/lib/crypto/messages';
import { getPlain, putPlain } from '@/lib/crypto/plain-cache';
import { decryptFrom, encryptFor } from '@/lib/crypto/session';
import type { SignalPayload } from './types';

export interface SignalCipher {
  ciphertext: string;
  e2ee_type: number;
}

/** Шифрує вміст сигналу тією самою Signal-сесією, що й чат. */
export async function encryptSignal(
  ctx: CryptoCtx,
  peerId: string,
  payload: SignalPayload,
): Promise<SignalCipher> {
  const out = await encryptFor(ctx.store, peerId, JSON.stringify(payload), ctx.fetchBundle);
  return { ciphertext: out.ciphertext, e2ee_type: out.type };
}

export type DecryptedSignal =
  | { ok: true; payload: SignalPayload }
  | { ok: false; reason: 'identity_changed' | 'failed' };

/** Розшифровує сигнал; помилку повертає значенням, щоб інтерфейс міг пояснити причину. */
export async function decryptSignal(
  ctx: CryptoCtx,
  fromUser: string,
  row: SignalCipher,
): Promise<DecryptedSignal> {
  try {
    const json = await decryptFrom(ctx.store, fromUser, row.ciphertext, row.e2ee_type);
    const payload = JSON.parse(json) as SignalPayload;
    if (payload?.v !== 1 || typeof payload.callId !== 'string')
      return { ok: false, reason: 'failed' };
    return { ok: true, payload };
  } catch (e) {
    const code = e instanceof E2EEError ? e.code : undefined;
    return { ok: false, reason: code === 'IDENTITY_CHANGED' ? 'identity_changed' : 'failed' };
  }
}

/**
 * Те саме, але з локальним кешем: повідомлення ratchet розшифровується лише один раз,
 * а сигнал можуть обробити повторно (перезавантаження сторінки, друга вкладка).
 */
export async function decryptSignalCached(
  ctx: CryptoCtx,
  row: SignalCipher & { id: string; from_user: string },
): Promise<DecryptedSignal> {
  const key = `signal:${row.id}`;
  const hit = await getPlain(ctx.userId, key);
  if (hit) return { ok: true, payload: JSON.parse(hit) as SignalPayload };

  const res = await decryptSignal(ctx, row.from_user, row);
  if (res.ok) {
    await putPlain(ctx.userId, key, JSON.stringify(res.payload));
    return res;
  }
  // Інша вкладка могла розшифрувати цей самий сигнал якраз перед нами.
  const again = await getPlain(ctx.userId, key);
  return again ? { ok: true, payload: JSON.parse(again) as SignalPayload } : res;
}
