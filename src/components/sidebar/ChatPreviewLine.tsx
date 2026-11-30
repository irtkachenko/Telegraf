'use client';

import { useEffect, useState } from 'react';
import { useSupabaseAuth } from '@/components/auth/auth-context';
import { getPlain } from '@/lib/crypto/plain-cache';
import type { Message } from '@/types';

interface ChatPreviewLineProps {
  chatId: string;
  lastMessage?: Message | null;
  currentUserId?: string | null;
}

/** Прев'ю останнього повідомлення в списку чатів. */
export function ChatPreviewLine({ lastMessage, currentUserId }: ChatPreviewLineProps) {
  const { user } = useSupabaseAuth();
  const [plainText, setPlainText] = useState<string | null>(null);

  const isEncrypted = !!lastMessage?.is_encrypted;
  const messageId = lastMessage?.id;
  const userId = user?.id;

  // Для зашифрованих текст беремо з локального кешу розшифрованого (IndexedDB).
  useEffect(() => {
    setPlainText(null);
    if (!(messageId && isEncrypted && userId)) return;
    let cancelled = false;
    getPlain(userId, messageId)
      .then((raw) => {
        if (cancelled || !raw) return;
        try {
          const p = JSON.parse(raw) as { text?: string; attachments?: unknown[] };
          setPlainText(p.text?.trim() || (p.attachments?.length ? '📎 Медіа' : null));
        } catch {
          setPlainText(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [messageId, isEncrypted, userId]);

  const prefix = lastMessage?.sender_id === currentUserId ? 'Ви: ' : '';
  const hasAttachments =
    Array.isArray(lastMessage?.attachments) && (lastMessage?.attachments?.length ?? 0) > 0;

  let body: string;
  if (!lastMessage) body = 'Немає повідомлень';
  else if (isEncrypted) body = plainText || '🔒 Зашифроване повідомлення';
  else body = lastMessage.content || (hasAttachments ? '📎 Медіа' : 'Немає повідомлень');

  return (
    <>
      {prefix}
      {body}
    </>
  );
}