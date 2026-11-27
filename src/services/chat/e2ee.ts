import type { SupabaseClient } from '@supabase/supabase-js';
import { type BundleRow, type FetchBundle, toDeviceBundle } from '@/lib/crypto/bundle';
import type { IdentityUpload, PreKeyUpload } from '@/lib/crypto/keys';

export async function publishIdentity(sb: SupabaseClient, userId: string, k: IdentityUpload) {
  const { error } = await sb.from('e2ee_identity').upsert({
    user_id: userId,
    registration_id: k.registrationId,
    identity_key: k.identityKey,
    signed_prekey_id: k.signedPreKeyId,
    signed_prekey: k.signedPreKey,
    signed_prekey_signature: k.signedPreKeySignature,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

/** replace=true при скиданні ідентичності: старі prekeys більше недійсні. */
export async function publishPreKeys(
  sb: SupabaseClient,
  userId: string,
  keys: PreKeyUpload[],
  replace = false,
) {
  if (replace) {
    const { error } = await sb.from('e2ee_one_time_prekeys').delete().eq('user_id', userId);
    if (error) throw error;
  }
  if (!keys.length) return;
  const { error } = await sb
    .from('e2ee_one_time_prekeys')
    .upsert(keys.map((k) => ({ user_id: userId, key_id: k.keyId, public_key: k.publicKey })));
  if (error) throw error;
}

export async function hasServerIdentity(sb: SupabaseClient, userId: string) {
  const { count, error } = await sb
    .from('e2ee_identity')
    .select('user_id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) throw error;
  return (count ?? 0) > 0;
}

export async function countOneTimePreKeys(sb: SupabaseClient, userId: string) {
  const { count, error } = await sb
    .from('e2ee_one_time_prekeys')
    .select('key_id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) throw error;
  return count ?? 0;
}

export function makeFetchBundle(sb: SupabaseClient): FetchBundle {
  return async (targetUserId) => {
    const { data, error } = await sb.rpc('fetch_prekey_bundle', { target: targetUserId });
    if (error) throw error;
    return data ? toDeviceBundle(data as BundleRow) : null;
  };
}
