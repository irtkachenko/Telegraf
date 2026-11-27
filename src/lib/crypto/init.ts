import type { SupabaseClient } from '@supabase/supabase-js';
import {
  countOneTimePreKeys,
  hasServerIdentity,
  makeFetchBundle,
  publishIdentity,
  publishPreKeys,
} from '@/services/chat/e2ee';
import { generateIdentity, generatePreKeys, PREKEY_BATCH, PREKEY_LOW_WATERMARK } from './keys';
import { withCryptoLock } from './lock';
import type { CryptoCtx } from './messages';
import { getStore } from './store';

export interface InitResult {
  ctx: CryptoCtx;
  /** true: ключі згенеровано заново, а на сервері була стара ідентичність
   *  (новий браузер / очищені дані) — покажіть попередження. */
  identityReset: boolean;
}

/** Викликати один раз після входу (лише клієнт, не SSR). */
export function initE2EE(sb: SupabaseClient, userId: string): Promise<InitResult> {
  return withCryptoLock(async () => {
    const store = getStore(userId);
    const hasLocal = !!(await store.getIdentityKeyPair());
    const serverHas = await hasServerIdentity(sb, userId);

    let identityReset = false;
    if (!hasLocal || !serverHas) {
      await store.wipe();
      const identity = await generateIdentity(store);
      const preKeys = await generatePreKeys(store, PREKEY_BATCH);
      await publishIdentity(sb, userId, identity);
      await publishPreKeys(sb, userId, preKeys, true);
      identityReset = serverHas;
    } else if ((await countOneTimePreKeys(sb, userId)) < PREKEY_LOW_WATERMARK) {
      await publishPreKeys(sb, userId, await generatePreKeys(store, PREKEY_BATCH));
    }

    return { ctx: { userId, store, fetchBundle: makeFetchBundle(sb) }, identityReset };
  });
}
