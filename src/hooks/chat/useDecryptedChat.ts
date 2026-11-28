import { useEffect, useRef, useCallback, useState } from 'react';
import { decryptRow, type MessageRow, toUiMessage } from '@/lib/crypto/messages';
import type { Message } from '@/types';
import type { CryptoCtx } from '@/lib/crypto/messages';

interface UseDecryptedChatParams {
  rawMessages: Message[];
  ctx: CryptoCtx | null | undefined;
  recipientId: string | null | undefined;
}

interface UseDecryptedChatReturn {
  messages: Message[];
  untrustedPeer: string | null;
  retry: () => void;
  handleTrustKey: (peerId?: string, newKey?: string) => void;
}

export function useDecryptedChat({ rawMessages, ctx, recipientId }: UseDecryptedChatParams): UseDecryptedChatReturn {
  const messageMapRef = useRef<Map<string, Message>>(new Map());
  const [untrustedPeer, setUntrustedPeer] = useState<string | null>(null);
  const [ctxSnapshot, setCtxSnapshot] = useState<CryptoCtx | null>(null);

  // Sync ctx changes - skip if ctx is null/undefined to avoid type mismatch
  useEffect(() => {
    if (ctx) {
      setCtxSnapshot(ctx);
    }
  }, [ctx]);

  const retry = useCallback(() => {
    setUntrustedPeer(null);
    // Re-decrypt all messages with the latest ctx
    if (ctxSnapshot && rawMessages.length > 0) {
      for (const row of rawMessages) {
        decryptRow(ctxSnapshot, row as unknown as MessageRow).then((view) => {
          const uiMessage = toUiMessage(view);
          messageMapRef.current.set(row.id, { ...row, ...uiMessage } as Message);
        });
      }
    }
  }, [ctxSnapshot, rawMessages]);

  const handleTrustKey = useCallback(async (peerId?: string, newKey?: string) => {
    if (!ctxSnapshot || !recipientId) return;
    const id = peerId || recipientId;
    const key = newKey || '';
    try {
      await ctxSnapshot.store.trustNewIdentity(id, { key, device_id: '' });
      setUntrustedPeer(id);
      retry();
    } catch (e) {
      console.error('Failed to trust key', e);
    }
  }, [ctxSnapshot, recipientId, retry]);

  // Decrypt messages on mount and when rawMessages or ctx changes
  useEffect(() => {
    if (!ctxSnapshot || !rawMessages.length) {
      // No E2EE, just use raw messages
      messageMapRef.current = new Map(rawMessages.map((m) => [m.id, m]));
      return;
    }

    const decryptedMap = new Map<string, Message>();
    for (const row of rawMessages) {
      decryptRow(ctxSnapshot, row as unknown as MessageRow).then((view) => {
        const uiMessage = toUiMessage(view);
        decryptedMap.set(row.id, view as unknown as Message);
      });
    }
    messageMapRef.current = decryptedMap;
  }, [ctxSnapshot, rawMessages]);

  // Convert Map to Message[] for return
  const messages = useRef(
    messageMapRef.current.size > 0 ? Array.from(messageMapRef.current.values()) : rawMessages
  ).current;

  return {
    messages,
    untrustedPeer,
    retry,
    handleTrustKey,
  };
}
