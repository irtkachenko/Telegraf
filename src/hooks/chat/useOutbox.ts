'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { getOutboxMessages, getOutboxVersion, subscribeOutbox } from '@/services/chat/outbox';

/** Вихідні (ще не підтверджені або невдалі) повідомлення чату + чи йде зараз відправка. */
export function useOutbox(chatId: string) {
  const v = useSyncExternalStore(subscribeOutbox, getOutboxVersion, () => 0);
  return useMemo(() => {
    void v; // версія сховища: перерахунок при кожній зміні черги
    const messages = getOutboxMessages(chatId);
    return { messages, isSending: messages.some((m) => m.send_status === 'sending') };
  }, [chatId, v]);
}
