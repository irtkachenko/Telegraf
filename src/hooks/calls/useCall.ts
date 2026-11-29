'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createOffer, createPeerConnection } from '@/lib/calls/webrtc';
import type { supabase } from '@/lib/supabase/client';
import { callsApi } from '@/services';
import { callSignalingApi } from '@/services/calls';
import { handleError } from '@/shared/lib/error-handler';
import { AuthError } from '@/shared/lib/errors';
import type { AppUser, CallRow, CallStatus, CallType } from '@/types';

export interface UseCallReturn {
  status: CallStatus;
  call: CallRow | null;
  isActive: boolean;
  isCaller: boolean;
  callType: CallType | null;
  callId: string | null;
  peerId: string | null;
  channel: ReturnType<typeof supabase.channel> | null;
  startCall: (chatId: string, peerId: string, type?: CallType) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: () => Promise<void>;
  reset: () => void;
}

/**
 * Хук для керування життєвим циклом WebRTC-дзвінка.
 * Стан-машина: idle → calling/ringing → ongoing → ended/missed/declined
 */
export function useCall(user: AppUser | null): UseCallReturn {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [call, setCall] = useState<CallRow | null>(null);
  const [callType, setCallType] = useState<CallType | null>(null);
  const [peerId, setPeerId] = useState<string | null>(null);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const callIdRef = useRef<string | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);

  const isActive = status === 'ongoing' || status === 'calling' || status === 'ringing';
  const isCaller = call?.caller_id === user?.id;

  // Підписка на сигналізацію для поточного дзвінка (офер/відповідь/завершення)
  useEffect(() => {
    return () => {
      if (channelRef.current) {
        try {
          callSignalingApi.unsubscribe(channelRef.current);
        } catch {
          // ігнорувати
        }
        channelRef.current = null;
      }
      peerConnectionRef.current?.close();
      peerConnectionRef.current = null;
    };
  }, []);

  const startCall = useCallback(
    async (chatId: string, targetPeerId: string, type: CallType = 'audio') => {
      if (!user) {
        throw new AuthError('Authentication required', 'CALL_AUTH_REQUIRED', 401);
      }

      try {
        setStatus('calling');
        setCallType(type);
        setPeerId(targetPeerId);

        // Створити запис дзвінка в БД
        const newCall = await callsApi.createCall({ chatId, type });
        callIdRef.current = newCall.id;
        setCall(newCall);

        // Підписатися на канал сигналізації
        const channel = callSignalingApi.createCallsChannel(chatId);
        channelRef.current = channel;

        await callSignalingApi.subscribe(channel);

        // Реєструвати обробники сигналізації на цьому каналі (офер/відповідь/завершення)
        callSignalingApi.onSignalingEvent(channel, 'call-answer', (payload) => {
          if (String(payload.from ?? '') === user?.id) return;
          setStatus('ongoing');
          setCall((prev) =>
            prev ? { ...prev, status: 'ongoing', started_at: new Date().toISOString() } : prev,
          );
        });

        callSignalingApi.onSignalingEvent(channel, 'call-hangup', () => {
          setStatus('ended');
        });

        callSignalingApi.onSignalingEvent(channel, 'call-decline', () => {
          setStatus('declined');
        });

        // Ініціалізувати WebRTC та створити SDP офер
        const pc = createPeerConnection({ callType: type });
        peerConnectionRef.current = pc;

        const offer = await createOffer(pc);

        // Надіслати call-offer собіседнику
        await callSignalingApi.sendOffer(channel, {
          callId: newCall.id,
          from: user.id,
          to: targetPeerId,
          sdp: offer.sdp ?? '',
          type,
        });

        setStatus('calling');
      } catch (error) {
        setStatus('idle');
        handleError(error, 'useCall.startCall');
        throw error;
      }
    },
    [user],
  );

  const acceptCall = useCallback(async () => {
    if (!(call && user)) return;

    try {
      setStatus('ongoing');
      await callsApi.updateCallStatus({
        callId: call.id,
        status: 'ongoing',
        startedAt: new Date().toISOString(),
      });
    } catch (error) {
      setStatus('idle');
      handleError(error, 'useCall.acceptCall');
      throw error;
    }
  }, [call, user]);

  const declineCall = useCallback(async () => {
    if (!(call && user)) return;

    try {
      setStatus('declined');
      await callsApi.updateCallStatus({
        callId: call.id,
        status: 'declined',
        endedAt: new Date().toISOString(),
      });

      if (channelRef.current && peerId) {
        await callSignalingApi.sendDecline(channelRef.current, {
          callId: call.id,
          from: user.id,
          to: peerId,
        });
      }
    } catch (error) {
      setStatus('idle');
      handleError(error, 'useCall.declineCall');
      throw error;
    }
  }, [call, user, peerId]);

  const endCall = useCallback(async () => {
    if (!(call && user)) return;

    try {
      setStatus('ended');
      await callsApi.updateCallStatus({
        callId: call.id,
        status: 'completed',
        endedAt: new Date().toISOString(),
      });

      if (channelRef.current && peerId) {
        await callSignalingApi.sendHangup(channelRef.current, {
          callId: call.id,
          from: user.id,
          to: peerId,
        });
      }
    } catch (error) {
      handleError(error, 'useCall.endCall');
      throw error;
    } finally {
      setTimeout(() => {
        setStatus('idle');
        setCall(null);
        setCallType(null);
        setPeerId(null);
        callIdRef.current = null;
        peerConnectionRef.current?.close();
        peerConnectionRef.current = null;
      }, 1000);
    }
  }, [call, user, peerId]);

  const reset = useCallback(() => {
    setStatus('idle');
    setCall(null);
    setCallType(null);
    setPeerId(null);
    callIdRef.current = null;
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    if (channelRef.current) {
      try {
        callSignalingApi.unsubscribe(channelRef.current);
      } catch {
        // ігнорувати
      }
      channelRef.current = null;
    }
  }, []);

  return {
    status,
    call,
    isActive,
    isCaller,
    callType,
    callId: callIdRef.current,
    peerId,
    channel: channelRef.current,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    reset,
  };
}
