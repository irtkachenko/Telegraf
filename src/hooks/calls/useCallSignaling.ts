'use client';

import { useCallback, useEffect, useRef } from 'react';
import { callSignalingApi } from '@/services/calls';
import { handleError } from '@/shared/lib/error-handler';

export interface UseCallSignalingReturn {
  subscribeToCall: (
    channel: ReturnType<typeof callSignalingApi.createCallsChannel>,
    handlers: CallEventHandlers,
  ) => void;
  unsubscribeFromCall: () => void;
}

export interface CallEventHandlers {
  onOffer?: (payload: {
    callId: string;
    sdp: string;
    from: string;
    type: 'audio' | 'video';
  }) => void;
  onAnswer?: (payload: { sdp: string; from: string }) => void;
  onIceCandidate?: (payload: {
    candidate: string;
    sdpMid: string | null;
    sdpMLineIndex: number | null;
    from: string;
  }) => void;
  onHangup?: (payload: { from: string }) => void;
  onDecline?: (payload: { from: string }) => void;
  onMute?: (payload: { from: string; muted: boolean }) => void;
  onVideoToggle?: (payload: { from: string; videoEnabled: boolean }) => void;
}

/**
 * Хук для підписки на події сигналізації WebRTC-дзвінка.
 * Обробляє broadcast-події з каналу calls:{chatId}.
 */
export function useCallSignaling(): UseCallSignalingReturn {
  const channelRef = useRef<ReturnType<typeof callSignalingApi.createCallsChannel> | null>(null);

  const subscribeToCall = (
    channel: ReturnType<typeof callSignalingApi.createCallsChannel>,
    handlers: CallEventHandlers,
  ) => {
    // Очистити попередній канал, якщо є
    if (channelRef.current) {
      try {
        callSignalingApi.unsubscribe(channelRef.current);
      } catch {
        // ігнорувати
      }
    }

    channelRef.current = channel;

    // Підписатися на події broadcast
    if (handlers.onOffer) {
      callSignalingApi.onSignalingEvent(
        channel,
        'call-offer',
        (payload: Record<string, unknown>) => {
          handlers.onOffer?.({
            callId: String(payload.callId ?? ''),
            sdp: String(payload.sdp ?? ''),
            from: String(payload.from ?? ''),
            type: (payload.type as 'audio' | 'video') ?? 'audio',
          });
        },
      );
    }
    if (handlers.onAnswer) {
      callSignalingApi.onSignalingEvent(
        channel,
        'call-answer',
        (payload: Record<string, unknown>) => {
          handlers.onAnswer?.({
            sdp: String(payload.sdp ?? ''),
            from: String(payload.from ?? ''),
          });
        },
      );
    }
    if (handlers.onIceCandidate) {
      callSignalingApi.onSignalingEvent(
        channel,
        'call-ice-candidate',
        (payload: Record<string, unknown>) => {
          handlers.onIceCandidate?.({
            candidate: String(payload.candidate ?? ''),
            sdpMid: payload.sdpMid as string | null,
            sdpMLineIndex: payload.sdpMLineIndex as number | null,
            from: String(payload.from ?? ''),
          });
        },
      );
    }
    if (handlers.onHangup) {
      callSignalingApi.onSignalingEvent(
        channel,
        'call-hangup',
        (payload: Record<string, unknown>) => {
          handlers.onHangup?.({ from: String(payload.from ?? '') });
        },
      );
    }
    if (handlers.onDecline) {
      callSignalingApi.onSignalingEvent(
        channel,
        'call-decline',
        (payload: Record<string, unknown>) => {
          handlers.onDecline?.({ from: String(payload.from ?? '') });
        },
      );
    }
    if (handlers.onMute) {
      callSignalingApi.onSignalingEvent(
        channel,
        'call-mute',
        (payload: Record<string, unknown>) => {
          handlers.onMute?.({
            from: String(payload.from ?? ''),
            muted: Boolean(payload.muted),
          });
        },
      );
    }
    if (handlers.onVideoToggle) {
      callSignalingApi.onSignalingEvent(
        channel,
        'call-video-toggle',
        (payload: Record<string, unknown>) => {
          handlers.onVideoToggle?.({
            from: String(payload.from ?? ''),
            videoEnabled: Boolean(payload.videoEnabled),
          });
        },
      );
    }

    // Активувати канал
    try {
      callSignalingApi.subscribe(channel);
    } catch (error: unknown) {
      handleError(error, 'useCallSignaling.subscribe');
    }
  };

  const unsubscribeFromCall = useCallback(() => {
    if (channelRef.current) {
      try {
        callSignalingApi.unsubscribe(channelRef.current);
      } catch {
        // ігнорувати
      }
      channelRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      unsubscribeFromCall();
    };
  }, [unsubscribeFromCall]);

  return {
    subscribeToCall,
    unsubscribeFromCall,
  };
}
