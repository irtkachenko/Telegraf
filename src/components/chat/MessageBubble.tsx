import { AnimatePresence, motion } from 'framer-motion';
import Linkify from 'linkify-react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  Edit,
  FileIcon,
  CheckSquare,
  Forward,
  LoaderCircle,
  Pin,
  PinOff,
  Reply,
  RotateCw,
  Smile,
  TextSelect,
  Trash2,
  User,
} from 'lucide-react';
import Image from 'next/image';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { QUICK_REACTIONS, type ReactionGroup } from '@/hooks/chat/useReactions';
import { useStorageUrl } from '@/hooks/useStorageUrl';
import { formatMessageDate, formatMessageTime } from '@/lib/date-utils';
import { isValidUrlForLinkify } from '@/lib/sanitize';
import { extractStorageRef } from '@/lib/storage-utils';
import { cn } from '@/lib/utils';
import type { AttachmentRef } from '@/lib/crypto/attachments';
import type { Attachment, Message } from '@/types';
import { discardOutgoing, retryOutgoing } from '@/services/chat/outbox';
import MessageMediaGrid from './MessageMediaGrid';
import E2EEAttachments from './E2EEAttachments';

interface MessageBubbleProps {
  message: Message;
  currentUserId: string | undefined;
  isRead?: boolean;
  isEditing?: boolean;
  onReply: (message: Message) => void;
  onEdit: (message: Message) => void;
  onDelete: (messageId: string) => void;
  onScrollToMessage: (messageId: string) => void;
  reactions?: ReactionGroup[];
  onReact?: (message: Message, emoji: string) => void;
  onForward?: (message: Message) => void;
  onPin?: (message: Message) => void;
  isPinned?: boolean;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (message: Message) => void;
  isHighlighed?: boolean;
  otherParticipantName?: string;
  onMediaSettled?: () => void;
  /** Chat id used as AES-GCM AAD during file decryption. */
  chatId?: string;
  /** True if this encrypted message could not be decrypted (key mismatch). */
  failedToDecrypt?: boolean;
  /** Вкладення зашифрованого повідомлення (з розшифрованого payload) */ e2eeAttachments?: AttachmentRef[];
}

const MessageBubble = memo(
  ({
    message,
    currentUserId,
    isRead,
    isEditing,
    onReply,
    onEdit,
    onDelete,
    onScrollToMessage,
    reactions,
    onReact,
    onForward,
    onPin,
    isPinned,
    selectionMode = false,
    isSelected = false,
    onToggleSelect,
    isHighlighed,
    otherParticipantName,
    onMediaSettled,
    chatId,
    failedToDecrypt = false,
    e2eeAttachments,
  }: MessageBubbleProps) => {
    const senderId = message.sender_id;
    const isMe = senderId === currentUserId;
    const isEdited = !!message.updated_at;

    // E2EE: не показуємо плейсхолдер «🔒» — поки не розшифровано, показуємо нейтральний стан.
    const isEncryptedUndecrypted =
      !!message.is_encrypted &&
      (message.content === null || message.content === '' || message.content === '🔒');

    const mediaAttachments =
      message.attachments?.filter((a: Attachment) => a.type === 'image' || a.type === 'video') ||
      [];
    const fileAttachments = message.attachments?.filter((a: Attachment) => a.type === 'file') || [];

    const formattedDate = formatMessageTime(message.created_at);
    const fullDate = formatMessageDate(message.created_at);

    // Get sender display details
    const senderName =
      message.sender?.name || (isMe ? 'Ви' : otherParticipantName || 'Користувач Telegraf');
    const senderImage = message.sender?.image;

    const { getUrl } = useStorageUrl();

    const isFailed = message.send_status === 'failed';
    const isOutgoing = !!message.send_status; // ще в черзі відправки (немає на сервері)
    const textRef = useRef<HTMLDivElement>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    // Текст за замовчуванням НЕ виділяється: дотик/клік відкриває меню повідомлення.
    // Виділення вмикається пунктом «Виділити текст» і вимикається кліком повз текст.
    const [selectable, setSelectable] = useState(false);
    useEffect(() => {
      if (!selectable) return;
      const off = (e: Event) => {
        if (textRef.current?.contains(e.target as Node)) return;
        setSelectable(false);
        window.getSelection()?.removeAllRanges();
      };
      document.addEventListener('pointerdown', off);
      return () => document.removeEventListener('pointerdown', off);
    }, [selectable]);
    const canReact = !!onReact && !isOutgoing && !selectionMode;

    /** Виділення всередині цієї бульбашки (якщо користувач виділив частину тексту). */
    const selectionInside = () => {
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (!sel || sel.isCollapsed || !textRef.current) return '';
      const node = sel.anchorNode;
      return node && textRef.current.contains(node) ? sel.toString() : '';
    };

    const handleCopy = async () => {
      const text = selectionInside() || message.content || '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        toast.success('Скопійовано', { duration: 1200 });
      } catch {
        toast.error('Не вдалося скопіювати');
      }
    };

    /** Як «Виділити» в Telegram: виділяє весь текст, далі можна підправити межі вручну. */
    const handleSelectText = () => {
      const el = textRef.current;
      const sel = window.getSelection();
      if (!(el && sel)) return;
      // Меню закривається й повертає фокус: вмикаємо виділення й виділяємо в наступному кадрі.
      setSelectable(true);
      setTimeout(() => {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }, 60);
    };

    const handleFileDownload = useCallback(
      async (file: Attachment) => {
        try {
          const ref = extractStorageRef(file.url);
          if (!ref) return;
          const signedUrl = await getUrl(ref.bucket, ref.path);
          window.open(signedUrl, '_blank', 'noopener,noreferrer');
        } catch {
          toast.error('Не вдалося завантажити файл');
        }
      },
      [getUrl],
    );

    return (
      <motion.div
        id={`message-${message.id}`}
        key={message.client_id || message.id}
        data-highlighted={isHighlighed}
        initial={false}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.12, ease: 'easeOut' }}
        onClick={selectionMode && !isOutgoing ? () => onToggleSelect?.(message) : undefined}
        onDoubleClick={
          canReact
            ? (e) => {
                // Подвійний клік по бульбашці = швидка реакція (не по тексту, щоб не заважати виділенню).
                if (window.getSelection()?.toString()) return;
                e.preventDefault();
                onReact?.(message, '👍');
              }
            : undefined
        }
        onMouseLeave={() => setPickerOpen(false)}
        className={cn(
          'w-full flex items-start gap-2.5 py-1.5 px-5 transition-colors duration-200 relative group',
          isMe ? 'flex-row-reverse' : 'flex-row',
          selectionMode && !isOutgoing && 'cursor-pointer',
          isSelected ? 'bg-[#5e6ad2]/15' : isHighlighed ? 'bg-[#5e6ad2]/6' : 'hover:bg-white/[0.02]',
        )}
      >
        {selectionMode && !isOutgoing && (
          <span
            aria-hidden
            className={cn(
              'absolute left-1.5 top-1/2 -translate-y-1/2 flex h-4 w-4 items-center justify-center rounded-full border text-[10px] leading-none',
              isSelected ? 'border-[#5e6ad2] bg-[#5e6ad2] text-white' : 'border-white/30',
            )}
          >
            {isSelected ? '✓' : ''}
          </span>
        )}
        {canReact && (
          <div
            className={cn(
              'absolute top-1/2 z-10 hidden -translate-y-1/2 md:block',
              isMe ? 'left-10' : 'right-10',
            )}
          >
            <button
              type="button"
              aria-label="Реакція"
              onClick={(e) => {
                e.stopPropagation();
                setPickerOpen((v) => !v);
              }}
              className="rounded-full bg-white/5 p-1.5 text-gray-400 opacity-0 transition-opacity hover:bg-white/10 hover:text-white group-hover:opacity-100 focus:opacity-100"
            >
              <Smile className="h-4 w-4" />
            </button>
            {pickerOpen && (
              <div
                className={cn(
                  'absolute bottom-full mb-1 flex gap-0.5 rounded-full border border-white/10 bg-[#121216] p-1 shadow-xl',
                  isMe ? 'left-0' : 'right-0',
                )}
              >
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPickerOpen(false);
                      onReact?.(message, emoji);
                    }}
                    className="h-7 w-7 rounded-full text-base hover:bg-white/10"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {/* Highlight Overlay */}
        <AnimatePresence>
          {isHighlighed && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-y-1 left-0 w-0.5 bg-[#5e6ad2] rounded-full pointer-events-none"
            />
          )}
        </AnimatePresence>

        {/* Sender Avatar - only show for other users */}
        {!isMe && (
          <div className="relative w-7 h-7 rounded-full shrink-0 select-none mt-1">
            <div className="w-full h-full rounded-full bg-gradient-to-br from-white/5 to-transparent flex items-center justify-center border border-white/10 overflow-hidden">
              {senderImage ? (
                <Image
                  src={senderImage}
                  alt={senderName}
                  fill
                  sizes="28px"
                  className="object-cover"
                />
              ) : (
                <User className="w-3.5 h-3.5 text-gray-500" />
              )}
            </div>
          </div>
        )}

        {/* Spacer for alignment when it's my message */}
        {isMe && <div className="w-7 shrink-0" />}

        {/* Message Container */}
        <div
          className={cn('flex flex-col min-w-0 max-w-[75%]', isMe ? 'items-end' : 'items-start')}
        >
          {/* Sender name - only for other users, above the bubble */}
          {!isMe && (
            <span className="text-[11px] font-semibold text-gray-400 transition-colors group-hover:text-gray-300 select-none mb-1">
              {senderName}
            </span>
          )}

          <ContextMenu>
            <ContextMenuTrigger
              className="w-full min-w-0 block"
              onContextMenuCapture={(e) => {
                // Якщо в бульбашці виділено текст, показуємо системне меню (Копіювати тощо).
                if (selectionInside()) e.stopPropagation();
              }}
            >
              <div className="flex flex-col min-w-0 w-full">
                <div
                  className={cn(
                    'min-w-0 max-w-full flex flex-col',
                    isEditing && 'ring-1 ring-[#5e6ad2]/40 rounded-lg overflow-hidden',
                  )}
                >
                  {/* Reply Target Details - Telegram readable style */}
                  {(() => {
                    const rId = message.reply_to_id;
                    if (!rId) return null;

                    const quote = message.e2eeReply;
                    const reply = message.reply_details || message.reply_to;
                    const fallbackReply = reply || {
                      id: rId,
                      sender: { name: null },
                      sender_id: null,
                      content: 'Завантаження...',
                      attachments: null,
                    };

                    const replySenderId = quote?.sid ?? fallbackReply.sender_id;
                    const replySenderName =
                      (quote ? null : fallbackReply.sender?.name) ||
                      (replySenderId === currentUserId
                        ? 'Ви'
                        : otherParticipantName || 'Співрозмовник');

                    return (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onScrollToMessage(fallbackReply.id);
                        }}
                        className={cn(
                          'mb-1.5 w-full max-w-lg flex flex-col items-start px-2.5 py-1.5 rounded-lg bg-white/[0.03] border-l-[3px] border-[#5e6ad2]/50 cursor-pointer hover:bg-white/[0.05] transition-colors text-[11px] text-left overflow-hidden min-w-0',
                          isMe && 'self-end',
                        )}
                      >
                        <span className="font-semibold text-[#6b7ae0] mb-0.5 truncate w-full block leading-tight">
                          {replySenderName}
                        </span>
                        <span className="text-gray-500 line-clamp-1 leading-snug">
                          {quote?.text
                            ? quote.text
                            : fallbackReply.content &&
                                fallbackReply.content !== '🔒' &&
                                fallbackReply.content !== 'Завантаження...'
                              ? fallbackReply.content
                              : fallbackReply.attachments?.length || quote
                                ? '📎 Вкладення'
                                : '...'}
                        </span>
                      </button>
                    );
                  })()}

                  {/* Bubble Content - Telegram readable style */}
                  <div
                    className={cn(
                      'rounded-xl px-3.5 py-2.5 w-full',
                      isMe ? 'bg-[#5e6ad2]/12 self-end' : 'bg-white/[0.04] self-start',
                      isFailed && 'bg-red-500/10 ring-1 ring-red-500/30',
                    )}
                  >
                    {message.e2eeForward && (
                      <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[#6b7ae0] select-none">
                        <Forward className="w-3 h-3 shrink-0" />
                        <span className="truncate">Переслано від {message.e2eeForward.name}</span>
                      </div>
                    )}

                    {/* Text Content */}
                    {isEncryptedUndecrypted ? (
                      failedToDecrypt ? (
                        <div className="text-[13px] leading-[1.4] text-gray-500 italic select-none">
                          🔒 Повідомлення недоступне для розшифрування
                        </div>
                      ) : null
                    ) : message.content ? (
                      <div
                        ref={textRef}
                        className={cn(
                          'text-[15px] leading-[1.5] whitespace-pre-wrap break-words block w-full max-w-full overflow-hidden min-w-0',
                          selectable
                            ? 'select-text cursor-text'
                            : 'select-none [-webkit-touch-callout:none]',
                        )}
                      >
                        <Linkify
                          options={{
                            target: '_blank',
                            rel: 'noopener noreferrer',
                            className:
                              'text-[#6b7ae0] hover:text-white underline underline-offset-2 transition-colors cursor-pointer',
                            validate: {
                              url: isValidUrlForLinkify,
                            },
                          }}
                        >
                          {message.content}
                        </Linkify>
                      </div>
                    ) : null}

                    {/* Media Attachments - Linear style: clean grid */}
                    {mediaAttachments.length > 0 && (
                      <div className="rounded-lg overflow-hidden mt-2 -mx-1 -mb-1 border border-white/[0.06]">
                        <MessageMediaGrid
                          items={mediaAttachments}
                          onMediaSettled={onMediaSettled}
                        />
                      </div>
                    )}

                    {e2eeAttachments && e2eeAttachments.length > 0 && (
  <E2EEAttachments items={e2eeAttachments} onSettled={onMediaSettled} />
)}

                    {/* Document/File Attachments - Linear style: clean file card */}
                    {fileAttachments.length > 0 && (
                      <div className="mt-2 space-y-1.5 max-w-md w-full min-w-0">
                        {fileAttachments.map((file: Attachment) => (
                          <button
                            key={file.id}
                            type="button"
                            disabled={!!file.uploading}
                            onClick={() => handleFileDownload(file)}
                            className="flex items-center gap-2.5 p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] transition-all w-full min-w-0 group cursor-pointer"
                          >
                            <div className="p-1.5 bg-[#5e6ad2]/10 rounded transition-colors shrink-0">
                              <FileIcon className="w-3.5 h-3.5 text-[#6b7ae0]" />
                            </div>
                            <div className="flex-1 min-w-0 overflow-hidden">
                              <p className="text-xs font-medium text-gray-300 truncate w-full block group-hover:text-white transition-colors">
                                {file.metadata?.name || 'Файл'}
                              </p>
                              <p className="text-[10px] text-gray-600 mt-0.5">
                                {file.metadata?.size
                                  ? `${(file.metadata.size / 1024 / 1024).toFixed(2)} MB`
                                  : 'розмір невідомий'}
                              </p>
                            </div>
                            {file.uploading ? (
                              <LoaderCircle className="w-3.5 h-3.5 text-[#6b7ae0] shrink-0 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5 text-gray-600 group-hover:text-gray-300 shrink-0 transition-colors" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {reactions && reactions.length > 0 && (
                      <div className={cn('mt-1.5 flex flex-wrap gap-1', isMe && 'justify-end')}>
                        {reactions.map((g) => (
                          <button
                            key={g.emoji}
                            type="button"
                            onClick={() => onReact?.(message, g.emoji)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[12px] leading-none transition-colors',
                              g.mine
                                ? 'border-[#5e6ad2]/60 bg-[#5e6ad2]/20 text-white'
                                : 'border-white/10 bg-white/[0.04] text-gray-300 hover:bg-white/[0.08]',
                            )}
                          >
                            <span>{g.emoji}</span>
                            {g.count > 1 && <span className="text-[11px]">{g.count}</span>}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Timestamp & Read Receipts - below message content */}
                    <div
                      className={cn(
                        'flex items-center gap-1.5 select-none mt-1.5',
                        isMe ? 'justify-end' : 'justify-start',
                      )}
                    >
                      <span
                        className="text-[10px] font-medium text-gray-600"
                        title={fullDate}
                        suppressHydrationWarning
                      >
                        {formattedDate}
                      </span>
                      {isEdited && (
                        <span className="text-[10px] font-medium text-gray-600">
                          (відредаговано)
                        </span>
                      )}
                      {/* Delivery/Read status */}
                      {isMe && (
                        <span className="inline-flex items-center">
                          {isFailed ? (
                            <AlertCircle className="w-3 h-3 text-red-400" aria-label="Не надіслано" />
                          ) : message.is_optimistic ? (
                            <Clock className="w-2.5 h-2.5 text-gray-600" aria-label="Надсилається" />
                          ) : isRead ? (
                            <CheckCheck className="w-2.5 h-2.5 text-[#6b7ae0]" />
                          ) : (
                            <Check className="w-2.5 h-2.5 text-gray-600" />
                          )}
                        </span>
                      )}
                    </div>

                    {isFailed && (
                      <div className="mt-2 pt-2 border-t border-red-500/20 flex flex-col gap-1.5">
                        <p className="text-[11px] leading-snug text-red-300/90">
                          {message.send_error || 'Не вдалося надіслати'}
                        </p>
                        <div className="flex gap-2 justify-end">
                          <button
                            type="button"
                            onClick={() => discardOutgoing(message.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" /> Видалити
                          </button>
                          <button
                            type="button"
                            onClick={() => retryOutgoing(message.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-white bg-red-500/30 hover:bg-red-500/45 transition-colors"
                          >
                            <RotateCw className="w-3 h-3" /> Повторити
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </ContextMenuTrigger>

            <ContextMenuContent className="z-[110] bg-[#121216] border border-white/[0.08] text-white rounded-lg p-1 w-56 shadow-xl">
              {!isOutgoing && onReact && (
                <div className="flex items-center justify-between gap-0.5 px-1 pb-1">
                  {QUICK_REACTIONS.map((emoji) => (
                    <ContextMenuItem
                      key={emoji}
                      onClick={() => onReact(message, emoji)}
                      className="h-7 w-7 justify-center rounded-md p-0 text-base cursor-pointer hover:bg-white/10"
                    >
                      {emoji}
                    </ContextMenuItem>
                  ))}
                </div>
              )}
              {!isOutgoing && onToggleSelect && (
                <ContextMenuItem
                  onClick={() => onToggleSelect(message)}
                  className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" /> Вибрати
                </ContextMenuItem>
              )}
              {!isOutgoing && (
                <ContextMenuItem
                  onClick={() => onReply(message)}
                  className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                >
                  <Reply className="w-3.5 h-3.5" /> Відповісти
                </ContextMenuItem>
              )}
              {!isEncryptedUndecrypted && !!message.content && (
                <>
                  <ContextMenuItem
                    onClick={handleCopy}
                    className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Копіювати
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={handleSelectText}
                    className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                  >
                    <TextSelect className="w-3.5 h-3.5" /> Виділити текст
                  </ContextMenuItem>
                </>
              )}
              {!isOutgoing && !isEncryptedUndecrypted && onForward && (
                <ContextMenuItem
                  onClick={() => onForward(message)}
                  className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                >
                  <Forward className="w-3.5 h-3.5" /> Переслати
                </ContextMenuItem>
              )}
              {!isOutgoing && onPin && (
                <ContextMenuItem
                  onClick={() => onPin(message)}
                  className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                >
                  {isPinned ? (
                    <>
                      <PinOff className="w-3.5 h-3.5" /> Відкріпити
                    </>
                  ) : (
                    <>
                      <Pin className="w-3.5 h-3.5" /> Закріпити
                    </>
                  )}
                </ContextMenuItem>
              )}
              {isFailed && (
                <>
                  <ContextMenuSeparator className="bg-white/[0.05]" />
                  <ContextMenuItem
                    onClick={() => retryOutgoing(message.id)}
                    className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Повторити
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => discardOutgoing(message.id)}
                    className="gap-2 text-xs py-1.5 rounded-md text-red-400 focus:text-red-400 focus:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Видалити
                  </ContextMenuItem>
                </>
              )}
              {isMe && !isOutgoing && (
                <>
                  <ContextMenuSeparator className="bg-white/[0.05]" />
                  {!message.is_encrypted && (
                    <ContextMenuItem
                      onClick={() => onEdit(message)}
                      className="gap-2 text-xs py-1.5 rounded-md hover:bg-white/5 cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" /> Редагувати
                    </ContextMenuItem>
                  )}
                  <ContextMenuItem
                    onClick={() => onDelete(message.id)}
                    className="gap-2 text-xs py-1.5 rounded-md text-red-400 focus:text-red-400 focus:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Видалити
                  </ContextMenuItem>
                </>
              )}
            </ContextMenuContent>
          </ContextMenu>
        </div>
      </motion.div>
    );
  },
);

MessageBubble.displayName = 'MessageBubble';

export default MessageBubble;
