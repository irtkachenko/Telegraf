'use client';

import { useEffect } from 'react';

// Викликати на сторінці чату: useClearChatNotifications(chatId)
// Закриває сповіщення цього чату у шторці, коли користувач відкрив чат у додатку.
export function useClearChatNotifications(chatId: string | undefined) {
  useEffect(() => {
    if (!chatId || !('serviceWorker' in navigator)) return;

    const clear = async () => {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const list = await reg?.getNotifications({ tag: `chat-${chatId}` });
      list?.forEach((n) => n.close());
    };

    clear();
    const onVisible = () => document.visibilityState === 'visible' && clear();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [chatId]);
}
