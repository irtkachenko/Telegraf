'use client';

import { useEffect, useState, useMemo } from 'react';
import { useCryptoCtx } from '@/hooks/useCryptoCtx';
import type { Message } from '@/types';

interface ChatPreviewLineProps {
  chatId: string;
  recipientId?: string;
  lastMessage?: Message | null;
  currentUserId?: string;
}

/**
 * Прев'ю останнього повідомлення в списку чатів.
 * Для Signal-зашифрованих повідомлень не показує плейсхолдер «🔒»: спершу
 * намагається розшифрувати через локальну Signal-сесію, а показує нейтральний стан (без замка). Розшифровується автоматично, коли
 * з'являється можливість.
 */
export function ChatPreviewLine({
  chatId,
  lastMessage,
  currentUserId,
}: ChatPreviewLineProps) {
  const { decryptRow, isEncrypted } = useCryptoCtx();
  const [decrypted, setDecrypted] = useState<{ id: string; text: string } | null>(null);

  // Load decrypted text once when message changes
  useEffect(() => {
    if (!lastMessage) return;

    let cancelled = false;
    (async () => {
      // Try to get cached decrypted text first
      try {
        const cachedText = await decryptRow(lastMessage);
        if (cachedText && !cancelled) {
          setDecrypted({ id: lastMessage.id, text: cachedText });
          return;
        }
      } catch {
        // cache not available - continue with Signal decryption
      }

      // Try Signal decryption if not already decrypted
      try {
        const text = await decryptRow(lastMessage);
        if (text && !cancelled) {
          setDecrypted({ id: lastMessage.id, text });
        }
      } catch {
        // Failed to decrypt - keep neutral state
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [lastMessage]);

  const isCurrentDecrypted = decrypted?.id === lastMessage?.id;
  const displayText = isEncrypted
    ? isCurrentDecrypted
      ? decrypted!.text
      : '🔒 Зашифроване повідомлення'
    : lastMessage?.content || '';

  const prefix = lastMessage?.sender_id === currentUserId ? 'Ви: ' : '';
  const hasAttachments =
    Array.isArray(lastMessage?.attachments) && lastMessage.attachments.length > 0;
  const body =
    displayText && displayText.length > 0
      ? displayText
      : hasAttachments
        ? '📎 Медіа'
        : lastMessage
          ? '🔒 Зашифроване повідомлення'
          : 'Немає повідомлень';

  return (
    <>

      {prefix}
      {body}

    </>
  );
}
