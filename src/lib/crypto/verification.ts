import { createStore, del, get, set } from 'idb-keyval';
import { abToB64, b64ToAb, equalBuf } from './encoding';

/**
 * Локальна позначка «ключ співрозмовника перевірено поза застосунком».
 * Зберігаємо САМ перевірений ключ, а не просто прапорець: якщо ключ згодом
 * зміниться, позначка автоматично перестає діяти (статус `changed`).
 */
const stores = new Map<string, ReturnType<typeof createStore>>();
function dbFor(userId: string) {
  let s = stores.get(userId);
  if (!s) {
    s = createStore(`telegraf-e2ee-verified-${userId}`, 'kv');
    stores.set(userId, s);
  }
  return s;
}

export type VerificationStatus = 'unverified' | 'verified' | 'changed';

export const getVerifiedKey = (userId: string, peerId: string) =>
  get<string>(peerId, dbFor(userId));

export const setVerifiedKey = (userId: string, peerId: string, identityKey: ArrayBuffer) =>
  set(peerId, abToB64(identityKey), dbFor(userId));

export const clearVerifiedKey = (userId: string, peerId: string) => del(peerId, dbFor(userId));

/** verified: збігається з ключем, яким шифруємо; changed: перевіряли інший ключ. */
export function verificationStatus(
  verifiedKeyB64: string | undefined,
  currentKey: ArrayBuffer | undefined,
): VerificationStatus {
  if (!verifiedKeyB64) return 'unverified';
  if (!currentKey) return 'changed';
  return equalBuf(b64ToAb(verifiedKeyB64), currentKey) ? 'verified' : 'changed';
}