'use client';

import { useEffect, useRef, useState } from 'react';
import { type CryptoCtx, decryptRow, type MessageRow } from '@/lib/crypto/messages';
import type { Message } from '@/types';
import { useMessages } from './useMessages';

/**
 * Як у useMessages, але кожне отримане повідомлення пропускає через
 * decryptRow + toUiMessage-траснформування, щоб у UI потрапив розшифрований
 * текст (а у БД — лише шифротекст). Розшифровується послідовно за created_at,
 * щоб не пошкодити Double Ratchet (одна сесія на відправника).
 */
export function useE2EEMessages(chatId: string, isCloseToBottom: boolean, ctx: CryptoCtx | null) {
  const query = useMessages(chatId, isCloseToBottom);
  const [decrypted, setDecrypted] = useState<Message[]>(query.messages);
  const decryptingRef = useRef(false);

  useEffect(() => {
    if (!ctx || !query.messages.length) {
      setDecrypted(query.messages);
      return;
    }
    (async () => {
      if (decryptingRef.current) return;
      decryptingRef.current = true;
      try {
        const out: Message[] = [];
        // Послідовно, у порядку створення — один messageId розшифровується один раз.
        for (const row of query.messages) {
          const view = await decryptRow(ctx, row as unknown as MessageRow);
          const text =
            view.state === 'plain' || view.state === 'ok'
              ? (view.payload?.text ?? '')
              : view.state === 'unavailable'
                ? '🔒 Повідомлення недоступне на цьому пристрої'
                : view.state === 'failed'
                  ? '⚠️ Не вдалося розшифрувати повідомлення'
                  : '⚠️ Ключ безпеки співрозмовника змінився';
          out.push({
            ...(row as Message),
            content: text,
            e2ee_state: view.state,
          } as Message);
        }
        setDecrypted(out);
      } finally {
        decryptingRef.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, query.messages]);

  return { ...query, messages: decrypted };
}
