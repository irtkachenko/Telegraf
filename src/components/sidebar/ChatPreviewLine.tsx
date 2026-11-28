'use client';

import { useEffect, useState } from 'react';
import { useSupabaseAuth } from '@/components/auth/auth-context';
import type { Message } from '@/types';

interface ChatPreviewLineProps {
  chatId: string;
  recipientId?: string;
  lastMessage?: Message | null;
  currentUserId?: string;
}

/** Прев'ю останнього повідомлення в списку чатів. */
export function ChatPreviewLine({ chatId, lastMessage, currentUserId }: ChatPreviewLineProps) {
  const { user } = useSupabaseAuth();
  const [decrypted, setDecrypted] = useState<{ id: string; text: string } | null>(null);

  const isEncrypted = !!lastMessage && lastMessage.encrypted_content !== undefined && lastMessage.encrypted_content !== null;

  const hasAttachments =
    Array.isArray(lastMessage?.attachments) && lastMessage.attachments.length > 0;

  useEffect(() => {
    if (!lastMessage || !isEncrypted) return;

    let cancelled = false;
    (async () => {
      // просто плейсхолдер до Section 6 повної реалізації decryptRow
      if (!user?.id) return;
      // кеш розшифровки буде забезпечувати новий useDecryptedChat (розділ 5)
      // тимчасово нічого не робимо — показуємо нейтральний стан
    })();

    return () => {
      cancelled = true;
    };
  }, [chatId, lastMessage, isEncrypted, user?.id]);

  const prefix = lastMessage?.sender_id === currentUserId ? 'Ви: ' : '';

  const displayText = isEncrypted
    ? '' // placeholder — розділ 6 додасть «🔒 Зашифроване повідомлення»
    : lastMessage?.content || '';

  const body =
    displayText && displayText.length > 0
      ? displayText
      : hasAttachments
        ? '📎 Медіа'
        : isEncrypted
          ? '' // placeholder
          : 'Немає повідомлень';

  return (
    <>
      {prefix}
      {body && body !== '' ? body : isEncrypted ? '🔒 Зашифроване повідомлення' : 'Немає повідомлень'}
    </>
  );
}
