import type { DeviceType } from '@privacyresearch/libsignal-protocol-typescript';
import { b64ToAb } from './encoding';

/** Форма, яку повертає RPC fetch_prekey_bundle. */
export interface BundleRow {
  registration_id: number;
  identity_key: string;
  signed_prekey_id: number;
  signed_prekey: string;
  signed_prekey_signature: string;
  one_time_prekey: { key_id: number; public_key: string } | null;
}

export type FetchBundle = (userId: string) => Promise<DeviceType | null>;

export function toDeviceBundle(r: BundleRow): DeviceType {
  return {
    registrationId: r.registration_id,
    identityKey: b64ToAb(r.identity_key),
    signedPreKey: {
      keyId: r.signed_prekey_id,
      publicKey: b64ToAb(r.signed_prekey),
      signature: b64ToAb(r.signed_prekey_signature),
    },
    preKey: r.one_time_prekey
      ? {
          keyId: r.one_time_prekey.key_id,
          publicKey: b64ToAb(r.one_time_prekey.public_key),
        }
      : undefined,
  };
}
