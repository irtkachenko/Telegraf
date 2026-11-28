'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type DecryptCache,
  decryptChatRows,
  resetUnsuccessful,
} from '@/lib/crypto/chat-decrypt';
import type { CryptoCtx } from '@/lib/crypto/messages';
import type { Message } from '@/types';

interface Params {
  rawMessages: Message[];
  ctx: CryptoCtx | null | undefined;
  recipientId: string | null | undefined;
}

/**
 * Розшифровка повідомлень чату. Результат живе в СТАНІ (а не в ref), щоб UI перемальовувався.
 * Поки ключів (ctx) немає, зашифровані рядки не показуються, а старі відкриті — так.
 */
export function useDecryptedChat({ rawMessages, ctx, recipientId }: Params) {
  const cacheRef = useRef<DecryptCache<Message>>(new Map());
  const [view, setView] = useState<{ messages: Message[]; untrustedPeer: string | null }>({
    messages: [],
    untrustedPeer: null,
  });
  const [version, setVersion] = useState(0);

  // Інший користувач або інші ключі: кеш розшифрованого більше не дійсний.
  const ctxUserId = ctx?.userId;
  // biome-ignore lint/correctness/useExhaustiveDependencies: скидаємо кеш лише при зміні користувача
  useEffect(() => {
    cacheRef.current = new Map();
  }, [ctxUserId]);

  void version; // зміна version перезапускає ефект (retry)
  if (!ctx) {
    setView({ messages: rawMessages.filter((m) => !m.is_encrypted), untrustedPeer: null });
    return;
  }
  let cancelled = false;
  void version; // зміна version перезапускає ефект (retry)
  useEffect(() => {
    let cancelled = false;
    decryptChatRows(ctx, rawMessages, cacheRef.current, () => cancelled)
      .then((res) => {
        if (cancelled || res.cancelled) return;
        setView({
          messages: res.rows,
          untrustedPeer: recipientId && res.changedPeers.includes(recipientId) ? recipientId : null,
        });
      })
      .catch((e) => console.error('[useDecryptedChat] decrypt failed', e));
    return () => {
      cancelled = true;
    };
  }, [rawMessages, ctx, recipientId, version]);
  const retry = useCallback(() => {
    resetUnsuccessful(cacheRef.current);
    setVersion((v) => v + 1);
  }, []);

  /** Ключ уже прийнято в SecurityKeyDisplay (trustNewIdentity): лишається перерозшифрувати. */
  const handleTrustKey = useCallback(() => retry(), [retry]);

  return { messages: view.messages, untrustedPeer: view.untrustedPeer, retry, handleTrustKey };
}
