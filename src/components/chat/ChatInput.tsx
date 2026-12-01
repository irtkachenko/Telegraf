'use client';

import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, Paperclip, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { E2EE_ENABLED, useCryptoCtx } from '@/components/auth/E2EEProvider';
import { EmojiPickerButton } from '@/components/chat/EmojiPickerButton';
import { useEditMessage } from '@/hooks/chat';
import { useSendMessageWithFiles } from '@/hooks/chat/useSendMessageWithFiles';
import { useStorageLimits } from '@/hooks/useDynamicStorageConfig';
import { useOptimisticAttachmentLazy } from '@/hooks/useOptimisticAttachmentLazy';
import { useOutbox } from '@/hooks/chat/useOutbox';
import type { CryptoCtx } from '@/lib/crypto/messages';

import { cn } from '@/lib/utils';
import { enqueueEncryptedMessage } from '@/services/chat/outbox';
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
  /** Розшифроване повідомлення, на яке відповідаємо (з нього беремо текст цитати). */
  replyTo?: Message | null;
  onReplyCancel?: () => void;
  editingMessage?: Message | null;
  onEditCancel?: () => void;
  onMessageSent?: () => void;
  isEncryptionBlocked?: boolean;
}

/** Чернетки по чатах (як у Telegram): лише в пам'яті вкладки, на диск відкритий текст не пишемо. */
const drafts = new Map<string, string>();

const MAX_TEXTAREA_HEIGHT = 168; // ~7 рядків, далі прокрутка

function autosize(el: HTMLTextAreaElement) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
}

export default function ChatInput({
  chatId,
  recipientId,
  setTyping,
  replyToId,
  replyTo,
  onReplyCancel,
  editingMessage,
  onEditCancel,
  onMessageSent,
  isEncryptionBlocked = false,
}: ChatInputProps) {
  const [content, setContent] = useState(() => drafts.get(chatId) ?? '');
  const { user } = useSupabaseAuth();
  const ctx = useCryptoCtx();

  const { attachments, addFiles, removeAttachment, clearAttachments, hasAttachments } =
    useOptimisticAttachmentLazy();
  const { getAcceptString } = useStorageLimits();
  const addFilesRef = useRef(addFiles);
  useEffect(() => {
    addFilesRef.current = addFiles;
  });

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

  const outbox = useOutbox(chatId);
  // Поки попереднє повідомлення відправляється, кнопка показує лоадер і заблокована:
  // повторні натискання/Enter не створюють дублікатів.
  const isBusy = outbox.isSending || sendMessageWithFiles.isPending || editMessage.isPending;
  const submittingRef = useRef(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  // Початок редагування підставляє текст; вихід з редагування очищує поле. На першому
  // рендері нічого не чіпаємо, щоб не стерти відновлену чернетку.
  const wasEditingRef = useRef(false);
  useEffect(() => {
    const wasEditing = wasEditingRef.current;
    wasEditingRef.current = !!editingMessage;
    if (!editingMessage && !wasEditing) return;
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

  // Чернетка зберігається для цього чату (не під час редагування чужого тексту).
  useEffect(() => {
    if (editingMessage) return;
    if (content) drafts.set(chatId, content);
    else drafts.delete(chatId);
  }, [chatId, content, editingMessage]);

  // Поле росте разом з текстом, як у Telegram.
  // biome-ignore lint/correctness/useExhaustiveDependencies: висоту треба перерахувати при зміні тексту
  useEffect(() => {
    if (textareaRef.current) autosize(textareaRef.current);
  }, [content]);

  // Перетягування файлів у вікно чату.
  const [isDragging, setIsDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types?.includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setIsDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setIsDragging(false);
    };
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setIsDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) void addFilesRef.current(files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  useEffect(() => {
    if (replyToId) {
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [replyToId]);

  const replyToMessage = !replyToId
    ? null
    : replyTo?.id === replyToId
      ? replyTo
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
    if (isBusy || submittingRef.current) return;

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

    submittingRef.current = true;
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
        // Повідомлення одразу з'являється в чаті (годинник), а черга outbox сама шифрує,
        // вантажить файли, повторює при збоях мережі й показує помилку, якщо не вийшло.
        enqueueEncryptedMessage({
          chatId,
          recipientId: recipientId!,
          ctx: ctx!,
          text: trimmed,
          files: attachments.map((a) => a.file),
          replyToId: replyToId ?? null,
          replyDetails: replyToMessage
            ? {
                id: replyToMessage.id,
                sender: { name: replyToMessage.sender?.name ?? null },
                content:
                  replyToMessage.content ||
                  (replyToMessage.e2eeAttachments?.length ? '📎 Вкладення' : ''),
                sender_id: replyToMessage.sender_id ?? undefined,
              }
            : null,
        });
        setContent('');
        setTyping(false);
        clearAttachments();
        onReplyCancel?.();
        onEditCancel?.();
        onMessageSent?.();
        textareaRef.current?.focus();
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
    } finally {
      submittingRef.current = false;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (editingMessage) {
        e.preventDefault();
        onEditCancel?.();
      } else if (replyToId) {
        e.preventDefault();
        onReplyCancel?.();
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      // На телефоні Enter = новий рядок, надсилання кнопкою (як у Telegram).
      const isTouch =
        typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
      if (isTouch) return;
      e.preventDefault();
      handleSubmit();
    }
  };

  /** Ctrl+V зі скріншотом/файлом додає його як вкладення. */
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    void addFiles(
      files.map((f) =>
        f.name && f.name !== 'image.png'
          ? f
          : new File([f], `photo_${Date.now()}.${f.type.split('/')[1] || 'png'}`, { type: f.type }),
      ),
    );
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

  const isButtonVisible = content.trim().length > 0 || hasAttachments || isBusy;

  return (
    <div className="flex flex-col relative" style={{ willChange: 'transform' }}>
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-[900] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-blue-400/60 px-10 py-8 text-center text-sm font-medium text-blue-200">
            <Paperclip className="mx-auto mb-2 h-6 w-6" />
            Відпустіть, щоб прикріпити файли
          </div>
        </div>
      )}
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
            onPaste={handlePaste}
            enterKeyHint="send"
            placeholder="Напишіть повідомлення..."
            className={cn(
              'w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder:text-gray-500',
              'focus:outline-none focus:border-blue-500/50 transition-all duration-300',
              'resize-none overflow-y-auto leading-relaxed',
              'scrollbar-hide',
            )}
            style={{ minHeight: '44px', maxHeight: `${MAX_TEXTAREA_HEIGHT}px` }}
          />
        </div>

        {isButtonVisible && (
          <button
            type="submit"
            disabled={
              isBusy ||
              (!content.trim() && !hasAttachments) ||
              (E2EE_ENABLED && isEncryptionBlocked)
            }
            aria-busy={isBusy}
            aria-label={isBusy ? 'Надсилаємо…' : 'Надіслати'}
            title={isBusy ? 'Надсилаємо…' : 'Надіслати'}
            className="p-3 mb-0.5 rounded-full bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 disabled:cursor-not-allowed transition-all shadow-lg shadow-blue-600/20 shrink-0"
          >
            {isBusy ? <LoaderCircle size={20} className="animate-spin" /> : <Send size={20} />}
          </button>
        )}
      </form>
    </div>
  );
}
