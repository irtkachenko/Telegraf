'use client';

import { useCallback, useEffect, useState } from 'react';
import { useCryptoCtx } from '@/components/auth/E2EEProvider';
import { b64ToAb, equalBuf } from '@/lib/crypto/encoding';
import { safetyNumber } from '@/lib/crypto/safety-number';
import {
  clearVerifiedKey,
  getVerifiedKey,
  setVerifiedKey,
  type VerificationStatus,
  verificationStatus,
} from '@/lib/crypto/verification';
import { supabase } from '@/lib/supabase/client';

export interface SafetyState {
  loading: boolean;
  error: string | null;
  /** Номер для ключа, яким ми реально шифруємо (закріпленого), інакше для ключа з сервера. */
  number: string | null;
  /** Номер для нового ключа, який зараз віддає сервер, якщо він відрізняється від закріпленого. */
  serverNumber: string | null;
  status: VerificationStatus;
}

const INITIAL: SafetyState = {
  loading: true,
  error: null,
  number: null,
  serverNumber: null,
  status: 'unverified',
};

/** Стан перевірки ключа співрозмовника: номер безпеки, чи перевірено, чи не підмінили ключ. */
export function useSafetyNumber(peerId: string | null | undefined) {
  const ctx = useCryptoCtx();
  const [state, setState] = useState<SafetyState>(INITIAL);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick лише перезапускає ефект
  useEffect(() => {
    void tick;
    if (!(ctx && peerId)) return;
    let cancelled = false;
    (async () => {
      try {
        const myPair = await ctx.store.getIdentityKeyPair();
        if (!myPair) throw new Error('Ваш ключ не ініціалізовано');
        const pinned = await ctx.store.getRemoteIdentity(peerId);
        const { data, error } = await supabase
          .from('e2ee_identity')
          .select('identity_key')
          .eq('user_id', peerId)
          .maybeSingle();
        if (error) throw error;
        const server = data ? b64ToAb(data.identity_key) : undefined;
        const inUse = pinned ?? server;
        if (!inUse) throw new Error('Співрозмовник ще не має ключа шифрування');

        const mine = myPair.pubKey as ArrayBuffer;
        const number = await safetyNumber(ctx.userId, mine, peerId, inUse);
        const differs = !!pinned && !!server && !equalBuf(pinned, server);
        const serverNumber =
          differs && server ? await safetyNumber(ctx.userId, mine, peerId, server) : null;
        const status = verificationStatus(await getVerifiedKey(ctx.userId, peerId), inUse);
        if (!cancelled) setState({ loading: false, error: null, number, serverNumber, status });
      } catch (e) {
        if (!cancelled) {
          setState({
            ...INITIAL,
            loading: false,
            error: e instanceof Error ? e.message : 'Помилка',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ctx, peerId, tick]);

  /** Позначити перевіреним саме той ключ, номер якого показано. */
  const markVerified = useCallback(async () => {
    if (!(ctx && peerId)) return;
    const pinned = await ctx.store.getRemoteIdentity(peerId);
    let key = pinned;
    if (!key) {
      const { data } = await supabase
        .from('e2ee_identity')
        .select('identity_key')
        .eq('user_id', peerId)
        .maybeSingle();
      if (data) key = b64ToAb(data.identity_key);
    }
    if (!key) return;
    await setVerifiedKey(ctx.userId, peerId, key);
    refresh();
  }, [ctx, peerId, refresh]);

  const unmarkVerified = useCallback(async () => {
    if (!(ctx && peerId)) return;
    await clearVerifiedKey(ctx.userId, peerId);
    refresh();
  }, [ctx, peerId, refresh]);

  /** Свідомо прийняти новий ключ із сервера (скидає стару сесію та позначку «перевірено»). */
  const acceptServerKey = useCallback(async () => {
    if (!(ctx && peerId)) return;
    const { data } = await supabase
      .from('e2ee_identity')
      .select('identity_key')
      .eq('user_id', peerId)
      .maybeSingle();
    if (!data) return;
    await ctx.store.trustNewIdentity(peerId, b64ToAb(data.identity_key));
    await clearVerifiedKey(ctx.userId, peerId);
    refresh();
  }, [ctx, peerId, refresh]);

  return { ...state, markVerified, unmarkVerified, acceptServerKey, refresh };
}