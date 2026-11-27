import { createStore, get, set } from 'idb-keyval';

/**
 * Повідомлення Double Ratchet розшифровується ЛИШЕ ОДИН РАЗ, тому розшифрований
 * текст обов'язково зберігаємо локально. Це також кеш власних надісланих повідомлень.
 */
const stores = new Map<string, ReturnType<typeof createStore>>();
function dbFor(userId: string) {
  let s = stores.get(userId);
  if (!s) {
    s = createStore(`telegraf-e2ee-plain-${userId}`, 'messages');
    stores.set(userId, s);
  }
  return s;
}

export const getPlain = (userId: string, messageId: string) =>
  get<string>(messageId, dbFor(userId));

export const putPlain = (userId: string, messageId: string, plaintext: string) =>
  set(messageId, plaintext, dbFor(userId));
