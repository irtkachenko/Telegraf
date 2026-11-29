import type { CallEndReason, CallMedia } from './types';

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected';

export interface CallState {
  phase: CallPhase;
  callId: string | null;
  peerId: string | null;
  peerName: string | null;
  media: CallMedia;
  muted: boolean;
  /** Коли розмова з'єдналась (для таймера). */
  connectedAt: number | null;
  /** Чому завершився останній дзвінок (для повідомлення користувачу). */
  endedReason: CallEndReason | null;
}

export const initialCallState: CallState = {
  phase: 'idle',
  callId: null,
  peerId: null,
  peerName: null,
  media: { audio: true, video: false },
  muted: false,
  connectedAt: null,
  endedReason: null,
};

export type CallEvent =
  | { type: 'start'; callId: string; peerId: string; peerName: string | null; media: CallMedia }
  | { type: 'incoming'; callId: string; peerId: string; media: CallMedia }
  | { type: 'peerName'; callId: string; name: string }
  | { type: 'answered' }
  | { type: 'accepted' }
  | { type: 'connected'; at: number }
  | { type: 'mute'; muted: boolean }
  | { type: 'end'; reason: CallEndReason | null }
  | { type: 'dismissNotice' };

/** Чиста машина станів дзвінка: усі переходи тут, побічні ефекти (WebRTC, мережа) поза нею. */
export function callReducer(state: CallState, ev: CallEvent): CallState {
  switch (ev.type) {
    case 'start':
      if (state.phase !== 'idle') return state;
      return {
        ...initialCallState,
        phase: 'outgoing',
        callId: ev.callId,
        peerId: ev.peerId,
        peerName: ev.peerName,
        media: ev.media,
      };
    case 'incoming':
      if (state.phase !== 'idle') return state;
      return {
        ...initialCallState,
        phase: 'incoming',
        callId: ev.callId,
        peerId: ev.peerId,
        media: ev.media,
      };
    case 'peerName':
      if (state.callId !== ev.callId) return state;
      return { ...state, peerName: ev.name };
    case 'answered':
      return state.phase === 'outgoing' ? { ...state, phase: 'connecting' } : state;
    case 'accepted':
      return state.phase === 'incoming' ? { ...state, phase: 'connecting' } : state;
    case 'connected':
      return state.phase === 'connecting'
        ? { ...state, phase: 'connected', connectedAt: ev.at }
        : state;
    case 'mute':
      return state.phase === 'idle' ? state : { ...state, muted: ev.muted };
    case 'end':
      if (state.phase === 'idle') return state;
      return { ...initialCallState, endedReason: ev.reason };
    case 'dismissNotice':
      return state.endedReason ? { ...state, endedReason: null } : state;
  }
}
