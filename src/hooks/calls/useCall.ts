'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createAnswer,
  createOffer,
  createPeerConnection,
  addIceCandidate,
  addStreamToConnection,
  setRemoteDescription,
  getRemoteStream,
  closeConnection,
} from '@/lib/calls/webrtc';
import type { supabase } from '@/lib/supabase/client';
import { callsApi } from '@/services';
import { callSignalingApi } from '@/services/calls';
import { handleError } from '@/shared/lib/error-handler';
import { AuthError } from '@/shared/lib/errors';
import type { AppUser, CallRow, CallStatus, CallType } from '@/types';
import { useCallMedia } from './useCallMedia';

export interface UseCallReturn {
  status: CallStatus;
  call: CallRow | null;
  isActive: boolean;
  isCaller: boolean;
  callType: CallType | null;
  callId: string | null;
  peerId: string | null;
  channel: ReturnType<typeof supabase.channel> | null;
  remoteStream: MediaStream | null;
  startCall: (chatId: string, peerId: string, type?: CallType) => Promise<void>;
  acceptCall: (offerSdp?: string, channel?: ReturnType<typeof callSignalingApi.createCallsChannel>) => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleAudio: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  reset: () => void;
  clearIncomingCall: () => void;
  remoteAudioMuted: boolean;
  remoteVideoEnabled: boolean;
  incomingCall: {
    callId: string;
    from: string;
    type: CallType;
  } | null;
}

/**
 * Хук для керування життєвим циклом WebRTC-дзвінка.
 * Стан-машина: idle → calling/ringing → ongoing → ended/missed/declined
 * Один канал calls:{chatId} використовується і ініціатором, і одержувачем.
 */
export function useCall(user: AppUser | null, chatId?: string): UseCallReturn {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [call, setCall] = useState<CallRow | null>(null);
  const [callType, setCallType] = useState<CallType | null>(null);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [remoteAudioMuted, setRemoteAudioMuted] = useState(false);
  const [remoteVideoEnabled, setRemoteVideoEnabled] = useState(false);
  const [incomingCall, setIncomingCall] = useState<{
    callId: string;
    from: string;
    type: CallType;
  } | null>(null);

  const { media: callMedia, setRemoteStream: setMediaRemoteStream } = useCallMedia();

  const toggleAudio = useCallback(async (): Promise<void> => {
    if (!mediaRef.current) return;
    mediaRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !track.enabled;
    });
    const enabled = mediaRef.current.getAudioTracks().some((t) => t.enabled);
    const channel = channelRef.current;
    const targetCallId = callIdRef.current;
    const targetPeerId = peerId;
    if (channel && targetCallId && targetPeerId && user) {
      void callSignalingApi.sendMute(channel, {
        callId: targetCallId,
        from: user.id,
        to: targetPeerId,
        muted: !enabled,
      });
    }
  }, [user, peerId]);

  const toggleVideo = useCallback(async (): Promise<void> => {
    if (!mediaRef.current) return;
    mediaRef.current.getVideoTracks().forEach((track) => {
      track.enabled = !track.enabled;
    });
    const enabled = mediaRef.current.getVideoTracks().some((t) => t.enabled);
    const channel = channelRef.current;
    const targetCallId = callIdRef.current;
    const targetPeerId = peerId;
    if (channel && targetCallId && targetPeerId && user) {
      void callSignalingApi.sendVideoToggle(channel, {
        callId: targetCallId,
        from: user.id,
        to: targetPeerId,
        videoEnabled: enabled,
      });
    }
  }, [user, peerId]);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const callIdRef = useRef<string | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const incomingOfferRef = useRef<{ sdp: string; from: string; callId: string; type: CallType } | null>(null);

  const isActive = status === 'ongoing' || status === 'calling' || status === 'ringing';
  const isCaller = call?.caller_id === user?.id;

  // Завжди підписуємося на канал дзвінків для поточного чату (щоб одержувач міг отримати вхідний дзвінок)
  useEffect(() => {
    if (!(chatId && user)) return;

    const channel = callSignalingApi.createCallsChannel(chatId);
    channelRef.current = channel;

    // Вхідний офер — одержувач бачить екран вхідного дзвінка
    callSignalingApi.onSignalingEvent(channel, 'call-offer', (payload) => {
      if (String(payload.from ?? '') === user.id) return;
      const from = String(payload.from ?? '');
      const callId = String(payload.callId ?? '');
      const type = (payload.type as CallType) || 'audio';
      const sdp = String(payload.sdp ?? '');
      setPeerId(from);
      setCallType(type);
      incomingOfferRef.current = { sdp, from, callId, type };
      setIncomingCall({ callId, from, type });
    });

    // Відповідь на наш офер — ініціатор встановлює remote description
    callSignalingApi.onSignalingEvent(channel, 'call-answer', (payload) => {
      if (String(payload.from ?? '') === user.id) return;
      const answerSdp = String(payload.sdp ?? '');
      const pc = peerConnectionRef.current;
      if (!pc || !answerSdp) return;
      setRemoteDescription(pc, {
        type: 'answer',
        sdp: answerSdp,
      });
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

    // ICE-кандидати від собіседника
    callSignalingApi.onSignalingEvent(channel, 'call-ice-candidate', (payload) => {
      const pc = peerConnectionRef.current;
      if (!pc) return;
      const candidate: RTCIceCandidateInit = {
        candidate: String(payload.candidate ?? ''),
        sdpMid: payload.sdpMid as string | null,
        sdpMLineIndex: payload.sdpMLineIndex as number | null,
      };
      void addIceCandidate(pc, candidate);
    });

    // Мут собіседника
    callSignalingApi.onSignalingEvent(channel, 'call-mute', (payload) => {
      const from = String(payload.from ?? '');
      if (from === user?.id) return;
      setRemoteAudioMuted(Boolean(payload.muted));
    });

    // Перемикання відео собіседника
    callSignalingApi.onSignalingEvent(channel, 'call-video-toggle', (payload) => {
      const from = String(payload.from ?? '');
      if (from === user?.id) return;
      setRemoteVideoEnabled(Boolean(payload.videoEnabled));
    });

    void callSignalingApi.subscribe(channel);

    // Перевірити активні дзвінки для цього чату (наприклад, якщо call-offer
    // прийшов раніше, ніж підписка на канал вдалася піднятися)
    void (async () => {
      try {
        const active = await callsApi.getActiveCalls(chatId);
        const incoming = active.find(
          (c) => String(c.caller_id) !== String(user.id),
        );
        if (incoming && !incomingCall) {
          setPeerId(String(incoming.caller_id));
          callIdRef.current = incoming.id;
          incomingOfferRef.current = {
            sdp: '',
            from: String(incoming.caller_id),
            callId: incoming.id,
            type: (incoming.type as CallType) || 'audio',
          };
          setIncomingCall({
            callId: incoming.id,
            from: String(incoming.caller_id),
            type: (incoming.type as CallType) || 'audio',
          });
        }
      } catch {
        // ігнорувати — broadcast все одно підніме вхідний дзвінок, якщо канал працює
      }
    })();

    return () => {
      try {
        callSignalingApi.unsubscribe(channel);
      } catch {
        // ігнорувати
      }
      peerConnectionRef.current?.close();
      peerConnectionRef.current = null;
      mediaRef.current?.getTracks().forEach((t) => t.stop());
      mediaRef.current = null;
      channelRef.current = null;
    };
  }, [chatId, user]);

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

        const channel = channelRef.current;

        // Ініціалізувати WebRTC, локальне медіа та створити SDP офер
        const pc = createPeerConnection({ callType: type });
        peerConnectionRef.current = pc;

        // Локальне медіа
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: type === 'video',
        });
        mediaRef.current = stream;
        addStreamToConnection(pc, stream);

        // ICE-кандидати — надсилаємо собіседнику
        pc.onicecandidate = (event) => {
          if (!event.candidate) return;
          void callSignalingApi.sendIceCandidate(channel!, {
            callId: newCall.id,
            from: user.id,
            to: targetPeerId,
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
          });
        };

        // Віддалений стрім через ontrack
        pc.ontrack = (event) => {
          const remote = getRemoteStream(pc);
          if (remote) {
            setMediaRemoteStream(remote);
          }
        };

        const offer = await createOffer(pc);

        // Надіслати call-offer собіседнику
        await callSignalingApi.sendOffer(channel!, {
          callId: newCall.id,
          from: user.id,
          to: targetPeerId,
          sdp: offer.sdp ?? '',
          type,
        });

        setStatus('calling');
      } catch (error) {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          reset();
          return;
        }
        setStatus('idle');
        handleError(error, 'useCall.startCall');
        throw error;
      }
    },
    [user],
  );

  const acceptCall = useCallback(async (offerSdp?: string, channel?: ReturnType<typeof callSignalingApi.createCallsChannel>) => {
    if (!user) return;

    const signalingChannel = channel || channelRef.current;
    if (!signalingChannel) return;

    const offer = offerSdp ?? incomingOfferRef.current?.sdp;
    const targetPeerId = peerId || incomingOfferRef.current?.from;
    const targetCallId = incomingOfferRef.current?.callId;
    if (!offer || !targetPeerId || !targetCallId) return;

    try {
      setStatus('ongoing');
      setPeerId(targetPeerId);
      callIdRef.current = targetCallId;
      await callsApi.updateCallStatus({
        callId: targetCallId,
        status: 'ongoing',
        startedAt: new Date().toISOString(),
      });

      // Одержувач: WebRTC відповідь (answer)
      const pc = createPeerConnection({ callType: callType ?? 'audio' });
      peerConnectionRef.current = pc;

      // Локальне медіа — запит доступу до мікрофона/камери
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: (callType ?? 'audio') === 'video',
      });
      mediaRef.current = stream;
      addStreamToConnection(pc, stream);

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        void callSignalingApi.sendIceCandidate(signalingChannel, {
          callId: targetCallId,
          from: user.id,
          to: targetPeerId,
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        });
      };

      pc.ontrack = (event) => {
        const remote = getRemoteStream(pc);
        if (remote) setMediaRemoteStream(remote);
      };

      await setRemoteDescription(pc, { type: 'offer', sdp: offer });
      const answer = await createAnswer(pc);
      await callSignalingApi.sendAnswer(signalingChannel, {
        callId: targetCallId,
        from: user.id,
        to: targetPeerId,
        sdp: answer.sdp ?? '',
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        reset();
        clearIncomingCall();
        return;
      }
      setStatus('idle');
      handleError(error, 'useCall.acceptCall');
      throw error;
    }
  }, [user, peerId, callType]);

  const declineCall = useCallback(async () => {
    const targetCallId = call?.id ?? incomingCall?.callId ?? callIdRef.current;
    const targetPeerId = peerId ?? incomingCall?.from;
    if (!(targetCallId && user)) return;

    try {
      setStatus('declined');
      await callsApi.updateCallStatus({
        callId: targetCallId,
        status: 'declined',
        endedAt: new Date().toISOString(),
      });

      if (channelRef.current && targetPeerId) {
        await callSignalingApi.sendDecline(channelRef.current, {
          callId: targetCallId,
          from: user.id,
          to: targetPeerId,
        });
      }
    } catch (error) {
      setStatus('idle');
      handleError(error, 'useCall.declineCall');
      throw error;
    }
  }, [call, user, peerId, incomingCall, callIdRef.current]);

  const endCall = useCallback(async () => {
    const targetCallId = call?.id ?? callIdRef.current ?? incomingCall?.callId;
    const targetPeerId = peerId ?? incomingCall?.from;
    if (!(targetCallId && user)) return;

    try {
      setStatus('ended');
      await callsApi.updateCallStatus({
        callId: targetCallId,
        status: 'completed',
        endedAt: new Date().toISOString(),
      });

      if (channelRef.current && targetPeerId) {
        await callSignalingApi.sendHangup(channelRef.current, {
          callId: targetCallId,
          from: user.id,
          to: targetPeerId,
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
        setRemoteAudioMuted(false);
        setRemoteVideoEnabled(false);
        callIdRef.current = null;
        mediaRef.current?.getTracks().forEach((t) => t.stop());
        mediaRef.current = null;
        peerConnectionRef.current?.close();
        peerConnectionRef.current = null;
      }, 1000);
    }
  }, [call, user, peerId, incomingCall, callIdRef.current]);

  const reset = useCallback(() => {
    setStatus('idle');
    setCall(null);
    setCallType(null);
    setPeerId(null);
    setRemoteAudioMuted(false);
    setRemoteVideoEnabled(false);
    setIncomingCall(null);
    callIdRef.current = null;
    mediaRef.current?.getTracks().forEach((t) => t.stop());
    mediaRef.current = null;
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

  const clearIncomingCall = useCallback(() => {
    setIncomingCall(null);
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
    remoteStream: callMedia.remoteStream,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleAudio,
    toggleVideo,
    reset,
    clearIncomingCall,
    remoteAudioMuted,
    remoteVideoEnabled,
    incomingCall,
  };
}
