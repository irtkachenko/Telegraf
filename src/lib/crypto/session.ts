import {
  SessionBuilder,
  SessionCipher,
  SignalProtocolAddress,
} from '@privacyresearch/libsignal-protocol-typescript';
import type { FetchBundle } from './bundle';
import { E2EEError } from './encoding';
import { withCryptoLock } from './lock';
import type { IdbSignalStore } from './store';

/** Один пристрій на акаунт (багатопристроєвість — наступний етап). */
export const DEVICE_ID = 1;

/** 3 = PreKeyWhisperMessage (перше повідомлення сесії), 1 = звичайне. */
export const MSG_TYPE_PREKEY = 3;
export const MSG_TYPE_WHISPER = 1;

const addr = (userId: string) => new SignalProtocolAddress(userId, DEVICE_ID);

export interface CipherOut {
  ciphertext: string; // base64 від бінарного рядка libsignal
  type: number;
}

export function encryptFor(
  store: IdbSignalStore,
  recipientId: string,
  plaintext: string,
  fetchBundle: FetchBundle,
): Promise<CipherOut> {
  return withCryptoLock(async () => {
    const address = addr(recipientId);
    const existing = await store.loadSession(address.toString());
    if (!existing) {
      const bundle = await fetchBundle(recipientId);
      if (!bundle) throw new E2EEError('RECIPIENT_NO_KEYS');
      try {
        await new SessionBuilder(store, address).processPreKey(bundle);
      } catch (e) {
        throw new E2EEError('IDENTITY_CHANGED', String(e));
      }
    }
    const cipher = new SessionCipher(store, address);
    const data = new TextEncoder().encode(plaintext);
    const msg = await cipher.encrypt(data.buffer as ArrayBuffer);
    if (!msg.body) throw new E2EEError('DECRYPT_FAILED', 'empty cipher body');
    return { ciphertext: btoa(msg.body), type: msg.type };
  });
}

export function decryptFrom(
  store: IdbSignalStore,
  senderId: string,
  ciphertextB64: string,
  type: number,
): Promise<string> {
  return withCryptoLock(async () => {
    const cipher = new SessionCipher(store, addr(senderId));
    const bin = atob(ciphertextB64);
    try {
      const buf =
        type === MSG_TYPE_PREKEY
          ? await cipher.decryptPreKeyWhisperMessage(bin, 'binary')
          : await cipher.decryptWhisperMessage(bin, 'binary');
      return new TextDecoder().decode(buf);
    } catch (e) {
      if (e instanceof E2EEError) throw e;
      throw new E2EEError('DECRYPT_FAILED', String(e));
    }
  });
}
