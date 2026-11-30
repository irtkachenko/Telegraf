'use client';

import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { E2EE_ENABLED, useCryptoCtx } from '@/components/auth/E2EEProvider';
import { EmojiPickerButton } from '@/components/chat/EmojiPickerButton';
import { useEditMessage } from '@/hooks/chat';
import { useSendMessageWithFiles } from '@/hooks/chat/useSendMessageWithFiles';
import { useStorageLimits } from '@/hooks/useDynamicStorageConfig';
import { useOptimisticAttachmentLazy } from '@/hooks/useOptimisticAttachmentLazy';
import type { AttachmentRef } from '@/lib/crypto/attachments';
import { encryptFile } from '@/lib/crypto/attachments';
import type { CryptoCtx } from '@/lib/crypto/messages';

import { cn } from '@/lib/utils';
import { sendEncryptedMessage } from '@/services/chat/send-encrypted';
import { handleError } from '@/shared/lib/error-handler';
import { NetworkError } from '@/shared/lib/errors';
import type { Message } from '@/types';
import ComposerAddons from './ComposerAddons';

export type SendMode = 'encrypted' | 'wait' | 'blocked' | 'plain';

/**
 * Чиста функція вибору режиму відправки повідомлення.
 *
 * Правило безпеки: якщо E2EE увімкнено, результат НІКОЛИ не 'plain'
 * (ніколи не тихо переходимо на відкритий текст).
 *
 * - 'plain'  — E2EE вимкнено, надсилаємо як раніше.
 * - 'wait'   — ключі ще не готові (ctx/recipientId відсутні): показ toast
 *              «Шифрування ініціалізується» і НЕ надсилати.
 * - 'blocked'— ініціалізація впала / ключ не довірено: НЕ надсилати.
 * - 'encrypted' — готово до зашифрованої відправки.
 */
export function resolveSendMode(params: {
  e2eeEnabled: boolean;
  ctx: CryptoCtx | null;
  recipientId: string | null | undefined;
  blocked: boolean;
}): SendMode {
  const { e2eeEnabled, ctx, recipientId, blocked } = params;
  if (!e2eeEnabled) return 'plain';
  if (!ctx || !recipientId) return 'wait';
  if (blocked) return 'blocked';
  return 'encrypted';
}

interface ChatInputProps {
  chatId: string;
  recipientId?: string | null;
  setTyping: (typing: boolean) => void;
  replyToId?: string | null;
  onReplyCancel?: () => void;
  editingMessage?: Message | null;
  onEditCancel?: () => void;
  onMessageSent?: () => void;
  isEncryptionBlocked?: boolean;
}

export default function ChatInput({
  chatId,
  recipientId,
  setTyping,
  replyToId,
  onReplyCancel,
  editingMessage,
  onEditCancel,
  onMessageSent,
  isEncryptionBlocked = false,
}: ChatInputProps) {
  const [content, setContent] = useState('');
  const { user } = useSupabaseAuth();
  const ctx = useCryptoCtx();

  /** Шифрує текст і вкладення і відправляє через E2EE-рушій (лише текстовий вміст у шифротексті). */
  async function sendAsEncrypted(ctx: CryptoCtx, recipientId: string, text: string) {
    const { supabase: supabaseClient } = await import('@/lib/supabase/client');
    const refs: AttachmentRef[] = [];
    for (const a of attachments) {
      const enc = await encryptFile(a.file);
      const path = `${chatId}/${crypto.randomUUID()}`;
      const { error: upError } = await supabaseClient.storage.from('attachments').upload(path, enc.blob, {
        contentType: 'application/octet-stream',
        upsert: false,
      });
      if (upError) throw upError;
      refs.push({
        path,
        key: enc.key,
        iv: enc.iv,
        mime: enc.mime,
        size: enc.size,
        name: a.file.name,
      });
    }
    await sendEncryptedMessage(supabaseClient, ctx, {
      chatId,
      recipientId,
      text,
      attachments: refs.length ? refs : undefined,
    });
  }
  const { attachments, addFiles, removeAttachment, clearAttachments, hasAttachments } =
    useOptimisticAttachmentLazy();
  const { getAcceptString } = useStorageLimits();

  /** Вставляє емодзі в позицію курсора (або в кінець), зберігаючи фокус у полі. */
  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? content.length;
    const end = el?.selectionEnd ?? start;
    setContent(content.slice(0, start) + emoji + content.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + emoji.length;
      el?.setSelectionRange(pos, pos);
    });
  };
  const sendMessageWithFiles = useSendMessageWithFiles(chatId);
  const editMessage = useEditMessage(chatId);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    const timer = setTimeout(() => {
      if (editingMessage) {
        setContent(editingMessage.content || '');
        textareaRef.current?.focus();
      } else {
        setContent('');
      }
    }, 0);

    return () => clearTimeout(timer);
  }, [editingMessage]);

  useEffect(() => {
    if (replyToId) {
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [replyToId]);

  const replyToMessage = !replyToId
    ? null
    : queryClient
        .getQueryData<InfiniteData<Message[]>>(['messages', chatId])
        ?.pages?.flat()
        .find((m) => m.id === replyToId) || null;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = content.trim();
    const hasFiles = attachments.length > 0;
    const isEditingFlow = !!editingMessage;

    if (!trimmed && !hasFiles) return;

    if (isEditingFlow && !trimmed) {
      toast.error('Повідомлення не може бути порожнім');
      return;
    }

    const mode = resolveSendMode({
      e2eeEnabled: E2EE_ENABLED,
      ctx,
      recipientId: recipientId ?? null,
      blocked: isEncryptionBlocked,
    });

    // Е2EE увімкнено — ніколи не відправляємо відкритим текстом.
    if (mode === 'wait') {
      toast.info('Шифрування ініціалізується');
      return;
    }
    if (mode === 'blocked') {
      toast.error('Повідомлення заблоковано: ключ безпеки співрозмовника не довірено');
      return;
    }

    try {
      if (isEditingFlow && editingMessage) {
        await editMessage.mutateAsync({
          messageId: editingMessage.id,
          content: trimmed,
        });
        setContent('');
        setTyping(false);
        onEditCancel?.();
      } else if (mode === 'encrypted') {
        // ctx і recipientId гарантовано присутні, коли режим 'encrypted'.
        try {
          await sendAsEncrypted(ctx!, recipientId!, trimmed);
        } catch {
          handleError(
            new NetworkError(
              'Failed to send encrypted message',
              'message',
              'E2EE_SEND_ERROR',
              500,
            ),
            'ChatInput',
          );
          // НЕ очищаємо текст і вкладення при помилці шифрування.
          return;
        }
        setContent('');
        setTyping(false);
        clearAttachments();
        onReplyCancel?.();
        onEditCancel?.();
        onMessageSent?.();
      } else {
        // plain: E2EE вимкнено — відправляємо як раніше (регресія).
        const filesToSend = attachments.map((a) => a.file);
        setContent('');
        setTyping(false);
        clearAttachments();
        onReplyCancel?.();
        onEditCancel?.();
        onMessageSent?.();
        const clientId = crypto.randomUUID();
        await sendMessageWithFiles.mutateAsync({
          content: trimmed,
          files: filesToSend,
          reply_to_id: replyToId || undefined,
          client_id: clientId,
        });
      }
    } catch {
      handleError(
        new NetworkError('Failed to process message', 'message', 'MESSAGE_PROCESS_ERROR', 500),
        'ChatInput',
      );
      setContent(trimmed);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  useEffect(() => {
    setTyping(content.length > 0);
  }, [content, setTyping]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      await addFiles(Array.from(files));
    }
    e.target.value = '';
  };

  const isButtonVisible = content.trim().length > 0 || hasAttachments;

  return (
    <div className="flex flex-col relative" style={{ willChange: 'transform' }}>
      <ComposerAddons
        attachments={attachments.map(({ file, previewUrl, ...attachment }) => ({
          ...attachment,
          file,
          uploading: false,
          url: previewUrl,
          previewUrl,
        }))}
        onAttachmentRemove={removeAttachment}
        replyTo={replyToMessage}
        onReplyCancel={onReplyCancel}
        editingMessage={editingMessage || null}
        onEditCancel={onEditCancel}
        otherParticipantName="Співрозмовник"
        currentUserId={user?.id}
      />

      <form onSubmit={handleSubmit} className="p-3 sm:p-4 flex gap-2 items-end">
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          multiple
          className="hidden"
          accept={getAcceptString()}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-3 mb-0.5 rounded-full text-gray-400 hover:bg-white/10 hover:text-white transition-all"
          title="Додати файл"
        >
          <Paperclip size={20} />
        </button>

        <EmojiPickerButton onPick={insertEmoji} />

        <div className="flex-1 relative">
          <textarea
            ref={textareaRef}
            rows={1}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Напишіть повідомлення..."
            className={cn(
              'w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder:text-gray-500',
              'focus:outline-none focus:border-blue-500/50 transition-all duration-300',
              'resize-none overflow-y-auto leading-relaxed',
              'scrollbar-hide',
            )}
            style={{ minHeight: '44px' }}
          />
        </div>

        {isButtonVisible && (
          <button
            type="submit"
            disabled={
              sendMessageWithFiles.isPending ||
              (!content.trim() && !hasAttachments) ||
              (E2EE_ENABLED && isEncryptionBlocked)
            }
            className="p-3 mb-0.5 rounded-full bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50 transition-all shadow-lg shadow-blue-600/20 shrink-0"
          >
            <Send size={20} className={sendMessageWithFiles.isPending ? 'animate-pulse' : ''} />
          </button>
        )}
      </form>
    </div>
  );
}
