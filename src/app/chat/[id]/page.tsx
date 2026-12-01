'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Copy, Pin, Trash2, X } from 'lucide-react';
import Image from 'next/image';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { E2EE_ENABLED, useCryptoCtx } from '@/components/auth/E2EEProvider';
import ChatInput from '@/components/chat/ChatInput';
import ForwardDialog from '@/components/chat/ForwardDialog';
import MessageBubble from '@/components/chat/MessageBubble';
import SwipeToReply from '@/components/chat/SwipeToReply';
import { CallButton } from '@/components/calls/CallButton';
import { SafetyNumberDialog } from '@/components/chat/SafetyNumberDialog';
import { SecurityKeyDisplay } from '@/components/chat/SecurityKeyDisplay';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import {
  useChatDetails,
  useChatEvents,
  useDeleteMessage,
  useMessages,
  useScrollToMessage,
} from '@/hooks/chat';
import { usePresence } from '@/hooks/user';
import { toggleReaction, useReactions } from '@/hooks/chat/useReactions';
import { enqueueEncryptedMessage } from '@/services/chat/outbox';
import { toast } from 'sonner';
import { queryClient } from '@/lib/query-client';
import { useDecryptedChat } from '@/hooks/chat/useDecryptedChat';
import { useOutbox } from '@/hooks/chat/useOutbox';
import { useClearChatNotifications } from '@/hooks/useClearChatNotifications';
import { formatDayLabel, formatRelativeTime, isDifferentDay } from '@/lib/date-utils';
import { UnreadDivider } from '@/components/chat/UnreadDivider';
import { createClient } from '@/lib/supabase/client';
import { extractStorageRef } from '@/lib/storage-utils';
import { useStorageStore } from '@/store/useStorageStore';
import type { Message, AppUser } from '@/types';

export default function ChatPage() {
  const SMART_SCROLL_NEAR_BOTTOM_ITEMS = 10;
  const params = useParams();
  const id =
    params.id && typeof params.id === 'string'
      ? params.id
      : Array.isArray(params.id)
        ? params.id[0]
        : '';
  const router = useRouter();
  const { user, supabaseUser, loading: isAuthLoading } = useSupabaseAuth();
  const ctx = useCryptoCtx();

  const clearStorageEntries = useStorageStore((state) => state.clearEntries);
  const virtuosoRef = useRef<VirtuosoHandle>(null);

  const { data: chat, isLoading: isChatLoading, isError } = useChatDetails(id);
  const recipientId = chat?.participants?.find((p) => p.id !== user?.id)?.id;
  const [isCloseToBottom, setIsCloseToBottom] = useState(true);
  const isAtBottomRef = useRef(true);
  const isNearBottomRef = useRef(true);

  const baseMessages = useMessages(id, isCloseToBottom);
  const {
    messages: rawMessages,
    isLoading: isMessagesLoading,
    fetchPreviousPage,
    hasPreviousPage,
    isFetchingPreviousPage,
  } = baseMessages;

  // Decrypt messages using hook
  const { messages: decryptedMessages, untrustedPeer, handleTrustKey } = useDecryptedChat({
    rawMessages,
    ctx,
    recipientId,
  });

  const baseList = E2EE_ENABLED ? decryptedMessages : rawMessages;
  const outbox = useOutbox(id);

  // Вихідні з черги показуємо, доки справжній рядок не з'явиться в списку (той самий id),
  // і підставляємо в реплаї розшифрований текст батьківського повідомлення.
  const messages = useMemo(() => {
    const byId = new Map<string, Message>();
    for (const m of baseList) byId.set(m.id, m);
    const pending = outbox.messages.filter((m) => !byId.has(m.id));
    // Справжній рядок уже на сервері, але ще не розшифрований: лишаємо бульбашку з черги
    // (з фото/файлами й текстом) на тому ж місці, щоб не було порожнечі до появи розшифрованого.
    const outboxById = new Map(outbox.messages.map((m) => [m.id, m] as const));
    const merged = outboxById.size
      ? baseList.map((m) => {
          const ob = outboxById.get(m.id);
          const ready = m.e2ee_state === 'ok' || m.e2ee_state === 'plain' || !m.is_encrypted;
          return ob && !ready ? ob : m;
        })
      : baseList;
    const list = pending.length ? [...merged, ...pending] : merged;
    if (!E2EE_ENABLED) return list;
    return list.map((m) => {
      if (!m.reply_to_id) return m;
      const parent = byId.get(m.reply_to_id);
      if (!parent) return m;
      const text =
        parent.content && parent.content !== '🔒'
          ? parent.content
          : parent.e2eeAttachments?.length
            ? '📎 Вкладення'
            : null;
      if (!text) return m;
      const current = m.reply_details || m.reply_to;
      if (current?.content && current.content !== '🔒' && current.content !== 'Завантаження...') {
        return m;
      }
      return {
        ...m,
        reply_details: {
          id: parent.id,
          sender: { name: parent.sender?.name ?? null },
          content: text,
          sender_id: parent.sender_id ?? undefined,
        },
      };
    });
  }, [baseList, outbox.messages]);

  const { typingUsers, setTyping } = useChatEvents(id, supabaseUser);
  const { onlineUsers } = usePresence();
  const deleteMessage = useDeleteMessage(id);

  // При відкритті чату прибираємо його сповіщення із шторки
  useClearChatNotifications(id);

  const { scrollToMessage, highlightedId } = useScrollToMessage(
    virtuosoRef,
    messages,
    fetchPreviousPage,
    hasPreviousPage,
    id,
  );

  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [messageToDelete, setMessageToDelete] = useState<string | null>(null);
  const partnerName = chat?.participants?.find((p: AppUser) => p.id !== user?.id)?.name;
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [sel, setSel] = useState<{ chatId: string; ids: Set<string> }>({ chatId: id, ids: new Set() });
  // Виділення належить конкретному чату: в іншому чаті воно порожнє.
  const selected = useMemo(() => (sel.chatId === id ? sel.ids : new Set<string>()), [sel, id]);
  const [bulkDelete, setBulkDelete] = useState(false);
  const selectionMode = selected.size > 0;

  const toggleSelect = useCallback((m: Message) => {
    if (m.send_status) return;
    setSel((prev) => {
      const next = new Set(prev.chatId === id ? prev.ids : []);
      if (next.has(m.id)) next.delete(m.id);
      else next.add(m.id);
      return { chatId: id, ids: next };
    });
  }, [id]);
  const clearSelection = useCallback(() => setSel({ chatId: id, ids: new Set() }), [id]);

  // Esc виходить із режиму виділення.
  useEffect(() => {
    if (!selectionMode) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && clearSelection();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectionMode, clearSelection]);
  const reactionsByMessage = useReactions(id, user?.id);
  const pinnedId = (chat as { pinned_message_id?: string | null } | undefined)?.pinned_message_id ?? null;
  const pinnedMessage = pinnedId ? messages.find((m) => m.id === pinnedId) : undefined;

  const myId = user?.id;
  const handleReact = useCallback(
    (message: Message, emoji: string) => {
      if (myId) void toggleReaction(id, message.id, myId, emoji);
    },
    [id, myId],
  );

  const handlePin = useCallback(
    async (message: Message) => {
      const next = pinnedId === message.id ? null : message.id;
      const key = ['chat', id];
      const prev = queryClient.getQueryData(key);
      queryClient.setQueryData(key, (old: object | undefined) =>
        old ? { ...old, pinned_message_id: next } : old,
      );
      const { error } = await createClient().rpc('rpc_pin_message', {
        p_chat_id: id,
        p_message_id: next,
      });
      if (error) {
        queryClient.setQueryData(key, prev);
        toast.error('Не вдалося закріпити (чи накочено міграцію?)');
      }
    },
    [id, pinnedId],
  );

  const selectedMessages = messages.filter((m) => selected.has(m.id));
  const allSelectedMine = selectedMessages.length > 0 && selectedMessages.every((m) => m.sender_id === user?.id);

  const copySelected = async () => {
    const text = selectedMessages
      .map((m) => m.content)
      .filter((c): c is string => !!c && c !== '🔒')
      .join('\n');
    if (!text) {
      toast.info('У вибраних немає тексту');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Скопійовано', { duration: 1200 });
      clearSelection();
    } catch {
      toast.error('Не вдалося скопіювати');
    }
  };

  const deleteOne = useCallback(
    (messageId: string, paths: string[]) => {
      deleteMessage.mutate(messageId, {
        onSuccess: () => {
          if (!paths.length) return;
          createClient()
            ?.storage.from('attachments')
            .remove(paths)
            .catch(() => {});
        },
      });
    },
    [deleteMessage],
  );

  const handleForwardTo = useCallback(
    (targetChatId: string, partnerId: string) => {
      const m = forwarding;
      if (!(m && ctx)) return;
      const name = m.sender_id === user?.id ? user?.name || 'Ви' : m.sender?.name || partnerName || 'Користувач';
      enqueueEncryptedMessage({
        chatId: targetChatId,
        recipientId: partnerId,
        ctx,
        text: m.content ?? '',
        files: [],
        forwardRefs: m.e2eeAttachments ?? [],
        fwd: { name },
      });
      setForwarding(null);
      toast.success('Переслано');
      if (targetChatId !== id) router.push(`/chat/${targetChatId}`);
    },
    [forwarding, ctx, user?.id, user?.name, id, router, partnerName],
  );
  const showScrollButton = !isCloseToBottom;
  const [showLoader, setShowLoader] = useState(true);
  const isPageLoading = isAuthLoading || isChatLoading || isMessagesLoading;
  const prevMessagesRef = useRef<Message[]>([]);
  const initialScrollDoneRef = useRef(false);
  const pinToBottomUntilRef = useRef(0);
  const clearedMediaForChatRef = useRef<string | null>(null);

  const getMessageKey = useCallback((message: Message) => message.client_id || message.id, []);

  const scrollToBottom = useCallback(
    (behavior: 'auto' | 'smooth' = 'auto', holdMs = 1400) => {
      if (!virtuosoRef.current || messages.length === 0) return;

      pinToBottomUntilRef.current = Date.now() + holdMs;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!virtuosoRef.current || messages.length === 0) return;
          virtuosoRef.current.scrollToIndex({
            index: messages.length - 1,
            align: 'end',
            behavior,
          });
        });
      });
    },
    [messages.length],
  );

  // Redirect on error only — не кидаємо користувача назад під час завантаження чату,
  // інакше тап по пуш-сповіщенні відкриє чат на секунду і відразу викине на список чатів.
  useEffect(() => {
    if (!isAuthLoading && !isChatLoading && !isMessagesLoading && isError) {
      router.replace('/');
    }
  }, [isAuthLoading, isChatLoading, isMessagesLoading, isError, router]);

  // Loader logic
  useEffect(() => {
    if (isPageLoading) return;
    // Hide loader with small delay for smoothness
    const timer = setTimeout(() => setShowLoader(false), 300);
    return () => clearTimeout(timer);
  }, [isPageLoading]);

  const isLoaderVisible = isPageLoading || showLoader;

  // Reset per-chat refs
  useEffect(() => {
    prevMessagesRef.current = [];
    initialScrollDoneRef.current = false;
    pinToBottomUntilRef.current = 0;
    isAtBottomRef.current = true;
    isNearBottomRef.current = true;
  }, []);

  // Refresh only current chat media cache when a chat opens/reloads.
  useEffect(() => {
    if (!id || isMessagesLoading) return;
    if (clearedMediaForChatRef.current === id) return;

    const keys = new Set<string>();
    const urls = new Set<string>();

    for (const message of messages) {
      const attachments = Array.isArray(message.attachments) ? message.attachments : [];

      for (const attachment of attachments) {
        const url = attachment?.url;
        if (!url || typeof url !== 'string' || url.startsWith('blob:')) continue;

        urls.add(url);
        keys.add(`${attachment.id}:${url}`);

        const storageRef = extractStorageRef(url);
        if (storageRef) {
          keys.add(`${storageRef.bucket}:${storageRef.path}`);
        }
      }
    }

    clearStorageEntries(Array.from(keys), Array.from(urls));
    clearedMediaForChatRef.current = id;
  }, [id, isMessagesLoading, messages, clearStorageEntries]);

  // Scroll rules:
  // - initial load -> jump to latest message
  // - append from current user (optimistic or own message) -> smooth scroll
  // - incoming append from another user -> smart auto-scroll if we are near bottom
  // - edit/delete/prepend history -> no auto-scroll
  useEffect(() => {
    if (messages.length === 0) {
      prevMessagesRef.current = [];
      return;
    }

    const prevMessages = prevMessagesRef.current;
    const isDataReady = !isMessagesLoading && !isChatLoading;

    if (isDataReady && !initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      scrollToBottom('auto', 2200);
      prevMessagesRef.current = messages;
      return;
    }

    if (prevMessages.length > 0) {
      const prevLastKey = getMessageKey(prevMessages[prevMessages.length - 1]);
      const currentLastKey = getMessageKey(messages[messages.length - 1]);
      const wasAppendedAtBottom =
        messages.length > prevMessages.length && prevLastKey !== currentLastKey;

      if (wasAppendedAtBottom) {
        const prevLastIndexInCurrent = messages.findIndex((m) => getMessageKey(m) === prevLastKey);
        const appendedMessages =
          prevLastIndexInCurrent === -1
            ? [messages[messages.length - 1]]
            : messages.slice(prevLastIndexInCurrent + 1);

        const hasOptimisticAppend = appendedMessages.some((m) => m.is_optimistic);
        const hasOwnAppend = appendedMessages.some(
          (m) => !!m.sender_id && m.sender_id === user?.id,
        );
        const hasIncomingAppend = appendedMessages.some(
          (m) => !!m.sender_id && m.sender_id !== user?.id && !m.is_optimistic,
        );

        if (hasOptimisticAppend || hasOwnAppend) {
          scrollToBottom('smooth', 1800);
        } else if (hasIncomingAppend && isCloseToBottom) {
          scrollToBottom('smooth', 1200);
        }
      }
    }

    prevMessagesRef.current = messages;
  }, [
    messages,
    isMessagesLoading,
    isChatLoading,
    scrollToBottom,
    getMessageKey,
    user?.id,
    isCloseToBottom,
  ]);

  const handleMessageMediaSettled = useCallback(() => {
    const shouldKeepPinned = isCloseToBottom || Date.now() < pinToBottomUntilRef.current;
    if (shouldKeepPinned) {
      virtuosoRef.current?.autoscrollToBottom();
    }
  }, [isCloseToBottom]);

  // Interaction Handlers
  const handleReply = (message: Message) => {
    setEditingMessage(null);
    setReplyingTo(message);
  };

  const handleEdit = (message: Message) => {
    setReplyingTo(null);
    setEditingMessage(message);
  };

  const handleScrollToMessage = (messageId: string) => {
    scrollToMessage(messageId, { align: 'center' });
  };

  // Build index map for O(1) read-status checks
  const messageIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < messages.length; i++) {
      map.set(messages[i].id, i);
    }
    return map;
  }, [messages]);

  const otherParticipant = chat?.participants?.find((p: AppUser) => p.id !== user?.id);
  const otherParticipantReadId =
    user?.id && chat
      ? chat.user_id === user.id
        ? chat.recipient_last_read_id
        : chat.user_last_read_id
      : null;
  const myReadId =
    user?.id && chat
      ? chat.user_id === user.id
        ? chat.user_last_read_id
        : chat.recipient_last_read_id
      : null;

  // «Нові повідомлення»: знімок позиції прочитаного на момент відкриття чату (як у Telegram),
  // щоб плашка не стрибала, поки ми читаємо.
  const [readSnapshot, setReadSnapshot] = useState<{ chatId: string; id: string | null } | null>(
    null,
  );
  if (chat && user?.id && readSnapshot?.chatId !== id) {
    setReadSnapshot({ chatId: id, id: myReadId ?? null });
  }

  const unreadAnchorId = useMemo(() => {
    if (!readSnapshot || readSnapshot.chatId !== id || !user?.id) return null;
    let start = 0;
    if (readSnapshot.id) {
      const idx = messageIndexMap.get(readSnapshot.id);
      if (idx === undefined) return null;
      start = idx + 1;
    }
    for (let i = start; i < messages.length; i++) {
      const m = messages[i];
      if (m.sender_id !== user.id && !m.send_status) return m.id;
    }
    return null;
  }, [readSnapshot, id, user?.id, messages, messageIndexMap]);

  const isOnline = otherParticipant && onlineUsers.has(otherParticipant.id);
  const isTypingNow = otherParticipant && typingUsers.has(otherParticipant.id);

  return (
    <div className="flex flex-col h-full w-full bg-background relative overflow-hidden">
      {isLoaderVisible && (
        <div className="absolute inset-0 z-30 flex items-center justify-center text-gray-400 bg-background backdrop-blur-md">
          <div className="flex flex-col items-center gap-2">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-medium animate-pulse">Завантаження чату...</p>
          </div>
        </div>
      )}
      {selectionMode && (
        <div className="absolute inset-x-0 top-0 z-30 flex items-center gap-2 border-b border-white/10 bg-[#0e1621] px-3 py-3 sm:px-6 sm:py-4">
          <button
            type="button"
            aria-label="Скасувати вибір"
            onClick={clearSelection}
            className="rounded-md p-1.5 text-gray-300 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
          <span className="flex-1 text-sm font-medium text-white">Вибрано: {selected.size}</span>
          <button
            type="button"
            onClick={copySelected}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-gray-200 hover:bg-white/10"
          >
            <Copy className="h-3.5 w-3.5" /> Копіювати
          </button>
          {allSelectedMine && (
            <button
              type="button"
              onClick={() => setBulkDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" /> Видалити
            </button>
          )}
        </div>
      )}
      {/* Header: sticky, не відʼїжджає вгору разом із прокруткою/клавіатурою */}
      <div
        className="px-3 sm:px-6 py-3 sm:py-4 border-b border-white/5 flex items-center justify-between backdrop-blur-xl bg-black/40 sticky top-0 z-20 shrink-0"
        style={{ opacity: isLoaderVisible ? 0 : 1 }}
      >
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-full overflow-hidden border border-white/10 shadow-lg">
            <Image
              src={otherParticipant?.image || '/default-avatar.png'}
              alt={otherParticipant?.name || 'User'}
              fill
              className="object-cover"
              sizes="(max-width: 640px) 40px, 44px"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-white tracking-tight truncate leading-tight">
                {otherParticipant?.name || 'Невідомий користувач'}
              </h2>
              {E2EE_ENABLED && untrustedPeer && (
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-amber-900/50 border border-amber-500/40 text-amber-300">
                  ⚠️ Ключ не довірено
                </span>
              )}
              {E2EE_ENABLED && recipientId && (
                <SafetyNumberDialog
                  peerId={recipientId}
                  peerName={otherParticipant?.name || 'Користувач'}
                  onTrust={handleTrustKey}
                />
              )}
              {E2EE_ENABLED && recipientId && (
                <CallButton peerId={recipientId} peerName={otherParticipant?.name || 'Користувач'} />
              )}
            </div>
            <div className="text-[10px] sm:text-[11px] font-medium transition-colors">
              {isTypingNow ? (
                <span className="text-blue-400 animate-pulse">друкує...</span>
              ) : isOnline ? (
                <span className="text-green-400">в мережі</span>
              ) : (
                <span className="text-gray-500">
                  {otherParticipant?.last_seen
                    ? `був(ла) ${formatRelativeTime(otherParticipant.last_seen)}`
                    : 'не в мережі'}
                </span>
              )}
            </div>
          </div>
        </div>
        {E2EE_ENABLED && untrustedPeer && recipientId && (
          <SecurityKeyDisplay
            peerId={recipientId}
            peerName={otherParticipant?.name || 'Користувач'}
            onTrust={handleTrustKey}
            className="w-full mt-3"
          />
        )}
      </div>

      {pinnedId && (
        <div className="flex items-center gap-2 border-b border-white/5 bg-black/30 px-4 py-1.5">
          <Pin className="h-3.5 w-3.5 shrink-0 text-[#6b7ae0]" />
          <button
            type="button"
            onClick={() => handleScrollToMessage(pinnedId)}
            className="min-w-0 flex-1 text-left"
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#8d96e9]">Закріплено</p>
            <p className="truncate text-xs text-gray-300">
              {pinnedMessage?.content ||
                (pinnedMessage?.e2eeAttachments?.length ? '📎 Вкладення' : 'Повідомлення')}
            </p>
          </button>
          <button
            type="button"
            aria-label="Відкріпити"
            onClick={() => pinnedMessage && handlePin(pinnedMessage)}
            className="rounded-md p-1 text-gray-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 relative min-h-0" style={{ opacity: isLoaderVisible ? 0 : 1 }}>
        {messages.length === 0 && !isMessagesLoading ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4">
            <div className="w-20 h-20 bg-white/5 rounded-3xl flex items-center justify-center mb-4 border border-white/10 shadow-2xl">
              <span className="text-3xl">💬</span>
            </div>
            <h3 className="text-white font-semibold text-lg mb-1">Поки що порожньо</h3>
            <p className="text-gray-500 text-sm max-w-[280px]">
              Напишіть щось, щоб розпочати бесіду!
            </p>
          </div>
        ) : messages.length > 0 ? (
          <Virtuoso
            ref={virtuosoRef}
            data={messages}
            computeItemKey={(_index, message) => message.client_id || message.id}
            initialTopMostItemIndex={{ index: 'LAST', align: 'end' }}
            followOutput={false}
            alignToBottom
            defaultItemHeight={72}
            atBottomThreshold={80}
            overscan={40}
            increaseViewportBy={{ bottom: 80, top: 60 }}
            className="no-scrollbar"
            atBottomStateChange={(atBottom) => {
              isAtBottomRef.current = atBottom;
              const next = atBottom || isNearBottomRef.current;
              setIsCloseToBottom((prev) => (prev === next ? prev : next));
            }}
            rangeChanged={(range) => {
              const lastIndex = messages.length - 1;
              if (lastIndex < 0) {
                isNearBottomRef.current = true;
                const next = isAtBottomRef.current || true;
                setIsCloseToBottom((prev) => (prev === next ? prev : next));
                return;
              }

              const distanceToBottom = lastIndex - range.endIndex;
              isNearBottomRef.current = distanceToBottom <= SMART_SCROLL_NEAR_BOTTOM_ITEMS;
              const next = isAtBottomRef.current || isNearBottomRef.current;
              setIsCloseToBottom((prev) => (prev === next ? prev : next));
            }}
            startReached={() => {
              if (hasPreviousPage && !isFetchingPreviousPage) {
                fetchPreviousPage();
              }
            }}
            itemContent={(_index, message) => {
              // O(1) пошук індексу повідомлення
              const currentMessageIndex = messageIndexMap.get(message.id);
              const otherReadIndex = otherParticipantReadId
                ? messageIndexMap.get(otherParticipantReadId)
                : undefined;
              const isRead =
                currentMessageIndex !== undefined &&
                otherReadIndex !== undefined &&
                currentMessageIndex <= otherReadIndex;

              const prev =
                currentMessageIndex !== undefined && currentMessageIndex > 0
                  ? messages[currentMessageIndex - 1]
                  : undefined;
              const showDay = !prev || isDifferentDay(prev.created_at, message.created_at);

              return (
                <div className="px-2 sm:px-6 lg:px-8 max-w-5xl mx-auto w-full py-0.5">
                  {showDay && (
                    <div className="flex justify-center py-2" suppressHydrationWarning>
                      <span className="rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-gray-400 backdrop-blur">
                        {formatDayLabel(message.created_at)}
                      </span>
                    </div>
                  )}
                  {unreadAnchorId === message.id && <UnreadDivider />}
                  <SwipeToReply
                    disabled={!!message.send_status || selectionMode}
                    onTrigger={() => handleReply(message)}
                  >
                  <MessageBubble
                    message={message}
                    reactions={reactionsByMessage.get(message.id)}
                    onReact={handleReact}
                    onForward={E2EE_ENABLED ? setForwarding : undefined}
                    onPin={handlePin}
                    isPinned={pinnedId === message.id}
                    selectionMode={selectionMode}
                    isSelected={selected.has(message.id)}
                    onToggleSelect={toggleSelect}
                    currentUserId={user?.id}
                    isRead={
                      // 1. Повідомлення відправив Я
                      message.sender_id === user?.id &&
                      // 2. У нас є ID прочитаного повідомлення від іншого користувача
                      !!otherParticipantReadId &&
                      // 3. O(1) порівняння індексів замість O(n) пошуку
                      isRead
                    }
                    isEditing={editingMessage?.id === message.id}
                    onReply={handleReply}
                    onEdit={handleEdit}
                    onDelete={setMessageToDelete}
                    onScrollToMessage={handleScrollToMessage}
                    isHighlighed={highlightedId === message.id}
                    otherParticipantName={otherParticipant?.name || undefined}
                    onMediaSettled={handleMessageMediaSettled}
                    e2eeAttachments={message.e2eeAttachments}
                  />
                  </SwipeToReply>
                </div>
              );
            }}
            components={{
              Header: () => (
                <div className="py-10 text-center">
                  {isFetchingPreviousPage ? (
                    <span className="text-[10px] text-gray-600 uppercase tracking-widest animate-pulse">
                      Завантаження...
                    </span>
                  ) : !hasPreviousPage && messages.length > 0 ? (
                    <span className="text-[10px] text-gray-600 uppercase tracking-widest opacity-50 italic">
                      Початок історії
                    </span>
                  ) : null}
                </div>
              ),
              Footer: () => <div className="h-10 w-full" />,
            }}
          />
        ) : null}

        <AnimatePresence>
          {showScrollButton && messages.length > 0 && (
            <motion.button
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              onClick={() => {
                scrollToBottom('smooth', 1600);
              }}
              className="absolute bottom-6 right-6 p-3 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 backdrop-blur-2xl text-white shadow-2xl z-10"
            >
              <ChevronDown className="w-5 h-5" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Input Section */}
      <div className="w-full border-t border-white/5 bg-black/40 backdrop-blur-2xl z-20">
        <div className="max-w-5xl mx-auto px-1.5 sm:px-4 py-2 sm:py-4">
          <ChatInput
            chatId={id}
            recipientId={recipientId}
            setTyping={setTyping}
            replyToId={replyingTo?.id}
            replyTo={replyingTo}
            onReplyCancel={() => setReplyingTo(null)}
            editingMessage={editingMessage}
            onEditCancel={() => setEditingMessage(null)}
            onMessageSent={() => {
              setReplyingTo(null);
              setEditingMessage(null);
            }}
            isEncryptionBlocked={E2EE_ENABLED && !!untrustedPeer}
          />
        </div>
        <div className="h-[env(safe-area-inset-bottom,16px)]" />
      </div>

      <ForwardDialog
        open={!!forwarding}
        onClose={() => setForwarding(null)}
        onPick={(c, partnerId) => handleForwardTo(c.id, partnerId)}
      />

      <ConfirmationDialog
        open={!!messageToDelete}
        onOpenChange={(open) => !open && setMessageToDelete(null)}
        title="Видалити повідомлення?"
        description="Ця дія незворотна. Повідомлення зникне для обох учасників."
        onConfirm={() => {
          if (messageToDelete) {
            // Файли зашифрованого повідомлення сервер не бачить (шляхи всередині шифротексту),
            // тож прибираємо їх зі сховища самі після успішного видалення.
            const paths =
              messages.find((m) => m.id === messageToDelete)?.e2eeAttachments?.map((a) => a.path) ??
              [];
            deleteOne(messageToDelete, paths);
            setMessageToDelete(null);
          }
        }}
        isLoading={deleteMessage.isPending}
      />

      <ConfirmationDialog
        open={bulkDelete}
        onOpenChange={setBulkDelete}
        title={`Видалити вибрані (${selectedMessages.length})?`}
        description="Ця дія незворотна. Повідомлення зникнуть для обох учасників."
        onConfirm={() => {
          for (const m of selectedMessages) {
            if (m.sender_id !== user?.id) continue;
            deleteOne(m.id, m.e2eeAttachments?.map((a) => a.path) ?? []);
          }
          setBulkDelete(false);
          clearSelection();
        }}
        isLoading={deleteMessage.isPending}
      />
    </div>
  );
}
