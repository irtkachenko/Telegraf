import type {
  Direction,
  KeyPairType,
  SessionRecordType,
  StorageType,
} from '@privacyresearch/libsignal-protocol-typescript';
import { createStore, del, entries, get, set } from 'idb-keyval';
import { E2EEError, equalBuf } from './encoding';

/** "userId.deviceId" -> "userId" (ідентичність зберігаємо на користувача) */
const nameOf = (encodedAddress: string) => encodedAddress.split('.')[0];

/**
 * Сховище Signal-стану в IndexedDB. Приватні ключі НІКОЛИ не залишають браузер.
 * Один екземпляр = одна БД (по одній на користувача).
 */
export class IdbSignalStore implements StorageType {
  private db: ReturnType<typeof createStore>;

  constructor(public readonly dbName: string) {
    this.db = createStore(dbName, 'kv');
  }

  // --- власна ідентичність ---
  async putIdentity(pair: KeyPairType, registrationId: number) {
    await set('identityKey', pair, this.db);
    await set('registrationId', registrationId, this.db);
  }
  getIdentityKeyPair() {
    return get<KeyPairType>('identityKey', this.db);
  }
  getLocalRegistrationId() {
    return get<number>('registrationId', this.db);
  }

  // --- довіра до ідентичностей співрозмовників (TOFU) ---
  async isTrustedIdentity(identifier: string, identityKey: ArrayBuffer, _direction: Direction) {
    const known = await get<ArrayBuffer>(`identity:${nameOf(identifier)}`, this.db);
    if (!known) return true; // перше знайомство
    return equalBuf(known, identityKey);
  }
  /**
   * ВАЖЛИВО: у @privacyresearch/libsignal-protocol-typescript@0.0.16 у processV3 немає
   * `await` перед isTrustedIdentity, тому перевірка довіри при ОТРИМАННІ prekey-повідомлення
   * ніколи не спрацьовує. Закриваємо це тут: saveIdentity викликається до збереження сесії
   * та видалення prekey, тож виняток безпечно скасовує розшифровку.
   * Свідоме прийняття нового ключа — через trustNewIdentity().
   */
  async saveIdentity(encodedAddress: string, publicKey: ArrayBuffer) {
    const key = `identity:${nameOf(encodedAddress)}`;
    const known = await get<ArrayBuffer>(key, this.db);
    if (known && !equalBuf(known, publicKey)) {
      throw new E2EEError('IDENTITY_CHANGED', nameOf(encodedAddress));
    }
    if (!known) await set(key, publicKey, this.db);
    return false;
  }
  getRemoteIdentity(userId: string) {
    return get<ArrayBuffer>(`identity:${userId}`, this.db);
  }
  /** Користувач підтвердив новий ключ співрозмовника після попередження. */
  async trustNewIdentity(userId: string, publicKey: ArrayBuffer) {
    await set(`identity:${userId}`, publicKey, this.db);
    await del(`session:${userId}.1`, this.db);
  }

  // --- one-time prekeys ---
  loadPreKey(id: string | number) {
    return get<KeyPairType>(`prekey:${id}`, this.db);
  }
  async storePreKey(id: string | number, pair: KeyPairType) {
    await set(`prekey:${id}`, pair, this.db);
  }
  async removePreKey(id: string | number) {
    await del(`prekey:${id}`, this.db);
  }
  async getNextPreKeyId() {
    return (await get<number>('nextPreKeyId', this.db)) ?? 1;
  }
  async setNextPreKeyId(n: number) {
    await set('nextPreKeyId', n, this.db);
  }

  // --- signed prekey ---
  loadSignedPreKey(id: string | number) {
    return get<KeyPairType>(`signedprekey:${id}`, this.db);
  }
  async storeSignedPreKey(id: string | number, pair: KeyPairType) {
    await set(`signedprekey:${id}`, pair, this.db);
  }
  async removeSignedPreKey(id: string | number) {
    await del(`signedprekey:${id}`, this.db);
  }

  // --- сесії Double Ratchet ---
  loadSession(address: string) {
    return get<SessionRecordType>(`session:${address}`, this.db);
  }
  async storeSession(address: string, record: SessionRecordType) {
    await set(`session:${address}`, record, this.db);
  }

  /** Повне очищення (скидання ідентичності). */
  async wipe() {
    const all = await entries(this.db);
    for (const [k] of all) await del(k, this.db);
  }
}

const stores = new Map<string, IdbSignalStore>();
export function getStore(userId: string) {
  let s = stores.get(userId);
  if (!s) {
    s = new IdbSignalStore(`telegraf-e2ee-${userId}`);
    stores.set(userId, s);
  }
  return s;
}
