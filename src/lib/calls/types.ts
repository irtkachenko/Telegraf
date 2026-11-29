/** Які треки в дзвінку. Зараз вмикаємо лише audio; video додається без зміни протоколу. */
export interface CallMedia {
  audio: boolean;
  video: boolean;
}

export type SignalKind = 'offer' | 'answer' | 'reject' | 'hangup' | 'busy';

/** Вміст сигналу; шифрується ЦІЛКОМ Signal-сесією, сервер бачить лише шифротекст. */
export interface SignalPayload {
  v: 1;
  callId: string;
  media: CallMedia;
  /** SDP з уже зібраними ICE-кандидатами (для offer та answer). */
  sdp?: string;
}

export type CallEndReason =
  | 'hangup'
  | 'rejected'
  | 'busy'
  | 'timeout'
  | 'failed'
  | 'identity_changed'
  | 'no_keys'
  | 'media_denied'
  | 'unavailable';

/** Скільки живе пропущений виклик та скільки дзвонимо, мс. */
export const RING_TIMEOUT_MS = 45_000;
