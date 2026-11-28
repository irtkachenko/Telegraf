'use client';

import { useEffect, useState } from 'react';
import { useSupabaseAuth } from '@/components/auth/auth-context';
import type { Message } from '@/types';
import { getPlain } from '@/lib/crypto/plain-cache';

interface ChatPreviewLineProps {
  chatId: string;
  recipientId?: string;
  lastMessage?: Message | null;
  currentUserId?: string;
}

/** Прев'ю останнього повідомлення в списку чатів. */
export function ChatPreviewLine({ chatId, lastMessage, currentUserId }: ChatPreviewLineProps) {
  const { user } = useSupabaseAuth();
  const [displayText, setDisplayText] = useState<string>('');

  const isEncrypted = !!lastMessage && lastMessage.is_encrypted;

  useEffect(() => {
    if (!lastMessage) return;

    let cancelled = false;

    ;(async () => {
      if (!user?.id) return;

      const plain = await getPlain(user.id, lastMessage.id);
      if (!cancelled && plain !== undefined && plain !== null) {
        try {
          const parsed = JSON.parse(plain);
          setDisplayText(parsed.text || '');
        } catch {
          setDisplayText('');
        }
      } else if (!cancelled) {
        // Cache miss - show locked icon
        setDisplayText('🔒 Зашифроване повідомлення');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [lastMessage, isEncrypted, user?.id]);

  const prefix = lastMessage?.sender_id === currentUserId ? 'Ви: ' : '';

  const body =
    displayText && displayText.length > 0
      ? displayText
      : isEncrypted
        ? '🔒 Зашифроване повідомлення'
        : lastMessage?.content || 'Немає повідомлень';

  return (
    <>
      {prefix}
      {body && body !== '' ? body : '🔒 Зашифроване повідомлення'}
    </>
  );
}
