import { KeyHelper } from '@privacyresearch/libsignal-protocol-typescript';
import { abToB64 } from './encoding';
import type { IdbSignalStore } from './store';

export const PREKEY_BATCH = 100;
export const PREKEY_LOW_WATERMARK = 20;

/** Публічна частина ідентичності, яка завантажується на сервер. */
export interface IdentityUpload {
  registrationId: number;
  identityKey: string;
  signedPreKeyId: number;
  signedPreKey: string;
  signedPreKeySignature: string;
}

export interface PreKeyUpload {
  keyId: number;
  publicKey: string;
}

/** Генерує нову ідентичність і signed prekey; приватні частини лишаються в store. */
export async function generateIdentity(store: IdbSignalStore): Promise<IdentityUpload> {
  const identityKeyPair = await KeyHelper.generateIdentityKeyPair();
  const registrationId = KeyHelper.generateRegistrationId();
  const signed = await KeyHelper.generateSignedPreKey(identityKeyPair, 1);

  await store.putIdentity(identityKeyPair, registrationId);
  await store.storeSignedPreKey(signed.keyId, signed.keyPair);

  return {
    registrationId,
    identityKey: abToB64(identityKeyPair.pubKey),
    signedPreKeyId: signed.keyId,
    signedPreKey: abToB64(signed.keyPair.pubKey),
    signedPreKeySignature: abToB64(signed.signature),
  };
}

/** Генерує пачку one-time prekeys з монотонними id. */
export async function generatePreKeys(
  store: IdbSignalStore,
  count = PREKEY_BATCH,
): Promise<PreKeyUpload[]> {
  let next = await store.getNextPreKeyId();
  const out: PreKeyUpload[] = [];
  for (let i = 0; i < count; i++) {
    const pk = await KeyHelper.generatePreKey(next);
    await store.storePreKey(pk.keyId, pk.keyPair);
    out.push({ keyId: pk.keyId, publicKey: abToB64(pk.keyPair.pubKey) });
    next++;
  }
  await store.setNextPreKeyId(next);
  return out;
}
