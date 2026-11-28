import { useCallback } from 'react';
import { MessageBubble } from './MessageBubble';
import type { Message } from '@/types';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { useStorageLimits } from '@/hooks/useDynamicStorageConfig';
import { cn } from '@/lib/utils';

export function MessageBubbleProps({
  message,
  currentUserId,
  onDownload,
  onDelete,
}: {
  message: Message;
  currentUserId: string | undefined;
  onDownload?: (attachment: Attachment) => void;
  onDelete?: (messageId: string) => void;
}) {
  const { attachments } = useStorageLimits();

  const decryptContext = useCallback<{
    userId: string;
    chatId: string;
    senderId?: string;
    senderDeviceId?: string;
  }>((messageId?: string) => {
    return {
      userId: currentUserId || '',
      chatId: message.chat_id || '',
      senderId: message.sender_id,
      senderDeviceId: message.sender_device_id,
    };
  }, [currentUserId, message]);

  const isEncryptedAttachment = useCallback(
    (file: typeof attachments[number]): boolean => {
      var _a;
      return ((_a = file.metadata) === null || _a === void 0
        ? void 0
        : _a.encrypted_metadata)?.length > 0;
    },
    [attachments],
  );

  // ... rest of component simplified for brevity
  return <MessageBubble message={message} {...props} />;
}
