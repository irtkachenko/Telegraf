'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { E2EE_ENABLED, useCryptoCtx } from '@/components/auth/E2EEProvider';
import { fetchIceServers } from '@/lib/calls/ice';
import {
  type CallDiagnostics,
  CallPeer,
  type MicResult,
  type PeerHandlers,
} from '@/lib/calls/peer';
import { type CallState, callReducer, initialCallState } from '@/lib/calls/reducer';
import { decryptSignalCached, encryptSignal } from '@/lib/calls/signals';
import {
  type CallEndReason,
  type CallMedia,
  RING_TIMEOUT_MS,
  type SignalKind,
  type SignalPayload,
} from '@/lib/calls/types';
import { E2EEError } from '@/lib/crypto/encoding';
import { supabase } from '@/lib/supabase/client';

interface SignalRow {
  id: string;
  call_id: string;
  from_user: string;
  to_user: string;
  kind: SignalKind;
  ciphertext: string;
  e2ee_type: number;
  created_at: string;
}

interface LiveCall {
  callId: string;
  peerId: string;
  media: CallMedia;
}

interface PendingOffer extends LiveCall {
  sdp: string;
}

interface CallContextValue {
  state: CallState;
  remoteStream: MediaStream | null;
  startCall: (peerId: string, peerName: string, media?: CallMedia) => Promise<void>;
  accept: () => Promise<void>;
  reject: () => Promise<void>;
  hangup: () => Promise<void>;
  /** Мікрофон: live (говоримо), muted (вимкнено нами), off (треків немає: ще не дозволено/нема пристрою). */
  mic: 'live' | 'muted' | 'off';
  /** Причина, чому мікрофон не вдалося ввімкнути (для підказки в плашці). */
  micIssue: 'denied' | 'none' | null;
  /** Назва помилки браузера (NotAllowedError тощо), для підказки. */
  micError: string | null;
  /** Стан дозволу браузера на мікрофон (Permissions API): denied = Chrome не питатиме, лише ручне налаштування. */
  micPerm: 'granted' | 'prompt' | 'denied' | null;
  /** Аватар співрозмовника (з профілю), якщо є. */
  peerImage: string | null;
  getDiagnostics: () => Promise<CallDiagnostics | null>;
  toggleMute: () => void;
  /** Камера: live (передаємо), off (вимкнено нами), none (камери немає / не дозволено). */
  cam: 'live' | 'off' | 'none';
  localVideo: MediaStream | null;
  toggleCamera: () => void;
  dismissNotice: () => void;
}

const CallContext = createContext<CallContextValue | null>(null);
export const useCall = () => useContext(CallContext);

// Таблиця call_signals не входить у згенеровані типи до `pnpm generate-types`,
// тому працюємо з нетипізованим клієнтом.
const db = () => supabase as unknown as SupabaseClient;

const AUDIO_ONLY: CallMedia = { audio: true, video: false };

/** Скільки чекаємо на встановлення зв'язку після прийняття, і скільки терпимо обрив. */
const CONNECT_TIMEOUT_MS = 25_000;
const LINK_LOST_GRACE_MS = 8_000;

function mapError(e: unknown): CallEndReason {
  if (e instanceof E2EEError) {
    if (e.code === 'IDENTITY_CHANGED') return 'identity_changed';
    if (e.code === 'RECIPIENT_NO_KEYS') return 'no_keys';
  }
  if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'NotFoundError')) {
    return 'media_denied';
  }
  return 'failed';
}

export function CallProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const ctx = useCryptoCtx();
  const [state, dispatch] = useReducer(callReducer, initialCallState);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micIssue, setMicIssue] = useState<'denied' | 'none' | null>(null);
  const [hasMicTrack, setHasMicTrack] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [peerImage, setPeerImage] = useState<string | null>(null);
  const [micPerm, setMicPerm] = useState<'granted' | 'prompt' | 'denied' | null>(null);
  const [localVideo, setLocalVideo] = useState<MediaStream | null>(null);
  const [cameraOff, setCameraOff] = useState(false);
  // Синхронний «живий» стан дзвінка (на відміну від state, не відстає від подій).
  const liveRef = useRef<LiveCall | null>(null);
  const peerRef = useRef<CallPeer | null>(null);
  const pendingOfferRef = useRef<PendingOffer | null>(null);
  const ringTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Таймер «з'єднання не встановилось» / «зв'язок обірвався» (після прийняття дзвінка).
  const linkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const onSignalRef = useRef<(row: SignalRow) => Promise<void>>(async () => {});

  const clearRing = useCallback(() => {
    if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
    ringTimerRef.current = null;
  }, []);

  const clearLink = useCallback(() => {
    if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
    linkTimerRef.current = null;
  }, []);

  const sendSignal = useCallback(
    async (peerId: string, kind: SignalKind, payload: SignalPayload) => {
      if (!ctx) throw new Error('E2EE не готове');
      const enc = await encryptSignal(ctx, peerId, payload);
      const { error } = await db().from('call_signals').insert({
        call_id: payload.callId,
        from_user: userId,
        to_user: peerId,
        kind,
        ciphertext: enc.ciphertext,
        e2ee_type: enc.e2ee_type,
      });
      if (error) throw error;
    },
    [ctx, userId],
  );

  const teardown = useCallback(
    (reason: CallEndReason | null) => {
      clearRing();
      clearLink();
      peerRef.current?.close();
      peerRef.current = null;
      pendingOfferRef.current = null;
      liveRef.current = null;
      setRemoteStream(null);
      setLocalVideo(null);
      setCameraOff(false);
      setMicIssue(null);
      setMicError(null);
      setPeerImage(null);
      setHasMicTrack(false);
      dispatch({ type: 'end', reason });
    },
    [clearLink, clearRing],
  );

  /** Завершити дзвінок локально й (за потреби) повідомити співрозмовника. */
  const endCall = useCallback(
    async (reason: CallEndReason | null, notify: SignalKind | null) => {
      const live = liveRef.current;
      teardown(reason);
      if (live && notify) {
        try {
          await sendSignal(live.peerId, notify, { v: 1, callId: live.callId, media: live.media });
        } catch {
          // співрозмовник дізнається по тайм-ауту
        }
      }
    },
    [sendSignal, teardown],
  );

  /** Якщо за `ms` з'єднання не встановилось (або обірвався) — завершуємо, а не висимо вічно. */
  const armLink = useCallback(
    (callId: string, ms: number) => {
      clearLink();
      linkTimerRef.current = setTimeout(() => {
        if (liveRef.current?.callId === callId) void endCall('failed', 'hangup');
      }, ms);
    },
    [clearLink, endCall],
  );
  const handlersFor = useCallback(
    (callId: string): PeerHandlers => ({
      onRemoteStream: (s) => setRemoteStream(s),
      onConnectionState: (st) => {
        console.info('[calls] connection state:', st);
        if (liveRef.current?.callId !== callId) return;
        if (st === 'connected') {
          clearLink();
          dispatch({ type: 'connected', at: Date.now() });
        } else if (st === 'disconnected') {
          armLink(callId, LINK_LOST_GRACE_MS);
        } else if (st === 'failed' || st === 'closed') {
          void endCall('failed', 'hangup');
        }
      },
    }),
    [armLink, clearLink, endCall],
  );

  const applyMic = useCallback((r: MicResult) => {
    setHasMicTrack(r === 'ok');
    setMicIssue(r === 'ok' ? null : r);
    setMicError(r === 'ok' ? null : (peerRef.current?.lastMicError ?? null));
    setLocalVideo(peerRef.current?.localVideoStream ?? null);
    setCameraOff(false);
    if (r === 'ok') {
      setMicPerm('granted');
    } else {
      // Permissions API може бути недоступне (Safari): тоді просто не знаємо.
      navigator.permissions
        ?.query({ name: 'microphone' as PermissionName })
        .then((s) => setMicPerm(s.state as 'granted' | 'prompt' | 'denied'))
        .catch(() => setMicPerm(null));
    }
  }, []);

  const startCall = useCallback(
    async (peerId: string, peerName: string, media: CallMedia = AUDIO_ONLY) => {
      if (!(E2EE_ENABLED && ctx) || liveRef.current) return;
      const callId = crypto.randomUUID();
      liveRef.current = { callId, peerId, media };
      dispatch({ type: 'start', callId, peerId, peerName, media });
      try {
        const peer = new CallPeer(await fetchIceServers(), handlersFor(callId));
        peerRef.current = peer;
        applyMic(await peer.startLocalMedia(media));
        const sdp = await peer.createOffer();
        if (liveRef.current?.callId !== callId) return; // скасовано, поки збирали кандидатів
        await sendSignal(peerId, 'offer', { v: 1, callId, media, sdp });
        ringTimerRef.current = setTimeout(() => void endCall('timeout', 'hangup'), RING_TIMEOUT_MS);
      } catch (e) {
        if (liveRef.current?.callId === callId) await endCall(mapError(e), null);
      }
    },
    [applyMic, ctx, endCall, handlersFor, sendSignal],
  );

  const accept = useCallback(async () => {
    const offer = pendingOfferRef.current;
    if (!(ctx && offer && liveRef.current?.callId === offer.callId)) return;
    pendingOfferRef.current = null;
    clearRing();
    try {
      const peer = new CallPeer(await fetchIceServers(), handlersFor(offer.callId));
      peerRef.current = peer;
      applyMic(await peer.startLocalMedia(offer.media));
      const sdp = await peer.acceptOffer(offer.sdp);
      dispatch({ type: 'accepted' });
      armLink(offer.callId, CONNECT_TIMEOUT_MS);
      await sendSignal(offer.peerId, 'answer', {
        v: 1,
        callId: offer.callId,
        media: offer.media,
        sdp,
      });
    } catch (e) {
      await endCall(mapError(e), 'reject');
    }
  }, [applyMic, armLink, clearRing, ctx, endCall, handlersFor, sendSignal]);
  const reject = useCallback(() => endCall(null, 'reject'), [endCall]);
  const hangup = useCallback(() => endCall(null, 'hangup'), [endCall]);

  const toggleMute = useCallback(() => {
    const peer = peerRef.current;
    if (!peer) return;
    if (!hasMicTrack) {
      // Мікрофона ще немає: просимо дозвіл прямо зараз (дія користувача, тому браузер спитає).
      void peer.enableMic().then((r) => {
        applyMic(r);
        if (r === 'ok') dispatch({ type: 'mute', muted: false });
      });
      return;
    }
    const next = !state.muted;
    peer.setMuted(next);
    dispatch({ type: 'mute', muted: next });
  }, [applyMic, hasMicTrack, state.muted]);
  const toggleCamera = useCallback(() => {
    const peer = peerRef.current;
    if (!peer?.hasCamera) return;
    const next = !cameraOff;
    peer.setCameraEnabled(!next);
    setCameraOff(next);
  }, [cameraOff]);
  const dismissNotice = useCallback(() => dispatch({ type: 'dismissNotice' }), []);

  // Профіль співрозмовника (ім'я, аватар) для плашки дзвінка.
  const { peerId, callId: stateCallId, peerName } = state;
  useEffect(() => {
    if (!(peerId && stateCallId)) return;
    let alive = true;
    void db()
      .from('users')
      .select('name,image')
      .eq('id', peerId)
      .maybeSingle()
      .then(({ data }) => {
        if (!(alive && data)) return;
        setPeerImage((data.image as string | null) ?? null);
        if (!peerName && data.name) {
          dispatch({ type: 'peerName', callId: stateCallId, name: data.name as string });
        }
      });
    return () => {
      alive = false;
    };
  }, [peerId, stateCallId, peerName]);

  const getDiagnostics = useCallback(async () => peerRef.current?.getDiagnostics() ?? null, []);

  const onSignal = useCallback(
    async (row: SignalRow) => {
      if (!ctx || row.from_user === userId || seenRef.current.has(row.id)) return;
      seenRef.current.add(row.id);

      // Розшифровуємо кожен сигнал, навіть якщо він нам не потрібен: ratchet має триматись у ногу.
      const res = await decryptSignalCached(ctx, row);
      if (!res.ok) {
        console.warn('[calls] cannot decrypt signal', row.kind, res.reason);
        return;
      }
      const p = res.payload;
      const live = liveRef.current;

      switch (row.kind) {
        case 'offer': {
          if (Date.now() - Date.parse(row.created_at) > RING_TIMEOUT_MS) return;
          if (live) {
            if (live.callId !== p.callId) {
              void sendSignal(row.from_user, 'busy', {
                v: 1,
                callId: p.callId,
                media: p.media,
              }).catch(() => {});
            }
            return;
          }
          if (!p.sdp) return;
          liveRef.current = { callId: p.callId, peerId: row.from_user, media: p.media };
          pendingOfferRef.current = { ...liveRef.current, sdp: p.sdp };
          dispatch({ type: 'incoming', callId: p.callId, peerId: row.from_user, media: p.media });
          ringTimerRef.current = setTimeout(() => void endCall('timeout', null), RING_TIMEOUT_MS);
          return;
        }
        case 'answer': {
          if (live?.callId !== p.callId || !peerRef.current || !p.sdp) return;
          clearRing();
          try {
            await peerRef.current.applyAnswer(p.sdp);
            dispatch({ type: 'answered' });
            armLink(p.callId, CONNECT_TIMEOUT_MS);
          } catch {
            await endCall('failed', 'hangup');
          }
          return;
        }
        case 'reject':
          if (live?.callId === p.callId) await endCall('rejected', null);
          return;
        case 'busy':
          if (live?.callId === p.callId) await endCall('busy', null);
          return;
        case 'hangup':
          if (live?.callId === p.callId) await endCall('hangup', null);
          return;
      }
    },
    [armLink, clearRing, ctx, endCall, sendSignal, userId],
  );

  useEffect(() => {
    onSignalRef.current = onSignal;
  }, [onSignal]);

  // Підписка на вхідні сигнали (RLS віддає лише ті, що адресовані нам).
  useEffect(() => {
    if (!(E2EE_ENABLED && ctx)) return;
    const client = db();
    const channel = client
      .channel(`call-signals:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'call_signals',
          filter: `to_user=eq.${userId}`,
        },
        (payload) => void onSignalRef.current(payload.new as SignalRow),
      )
      .subscribe(async (status) => {
        if (status !== 'SUBSCRIBED') return;
        // Наздоганяємо сигнали, що прийшли, поки сторінка завантажувалась.
        const since = new Date(Date.now() - RING_TIMEOUT_MS).toISOString();
        const { data } = await client
          .from('call_signals')
          .select('*')
          .eq('to_user', userId)
          .gte('created_at', since)
          .order('created_at', { ascending: true });
        for (const row of (data ?? []) as SignalRow[]) await onSignalRef.current(row);
      });
    return () => {
      void client.removeChannel(channel);
    };
  }, [ctx, userId]);

  // Закрили вкладку/вийшли: звільняємо мікрофон.
  useEffect(
    () => () => {
      peerRef.current?.close();
    },
    [],
  );

  return (
    <CallContext.Provider
      value={{
        state,
        remoteStream,
        startCall,
        accept,
        reject,
        hangup,
        mic: hasMicTrack ? (state.muted ? 'muted' : 'live') : 'off',
        micIssue,
        micError,
        micPerm,
        peerImage,
        getDiagnostics,
        toggleMute,
        cam: localVideo ? (cameraOff ? 'off' : 'live') : 'none',
        localVideo,
        toggleCamera,
        dismissNotice,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}
