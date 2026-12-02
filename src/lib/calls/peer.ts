import type { CallMedia } from './types';

export interface PeerHandlers {
  onRemoteStream: (stream: MediaStream) => void;
  onConnectionState: (state: RTCPeerConnectionState) => void;
}

const ICE_GATHER_TIMEOUT_MS = 4000;

/** ok: мікрофон працює; denied: користувач/браузер заборонив; none: пристрою немає. */
export type MicResult = 'ok' | 'denied' | 'none';

/**
 * Технічний стан з'єднання (без SDP і ключів) для екрана діагностики.
 */
export interface CallDiagnostics {
  connection: RTCPeerConnectionState;
  ice: RTCIceConnectionState;
  /** Скільки кандидатів зібрано за типами: host (локальні), srflx (через STUN), relay (через TURN). */
  gathered: { host: number; srflx: number; relay: number };
  /** Тип вибраної пари кандидатів: local/remote (host | srflx | prflx | relay). */
  pair: string | null;
  bytesIn: number;
  bytesOut: number;
}

/**
 * Обгортка над RTCPeerConnection. Свідомо БЕЗ trickle ICE: чекаємо, поки зберуться кандидати,
 * і шлемо один offer/answer з усім потрібним усередині SDP (менше зашифрованих сигналів).
 *
 * Розширення до відео: передайте media.video = true в startLocalMedia, на екрані покажіть
 * remote stream у <video>. Для вмикання відео посеред розмови знадобиться повторне
 * узгодження (renegotiation), протокол сигналів його вже допускає.
 */
export class CallPeer {
  private pc: RTCPeerConnection;
  private local: MediaStream | null = null;
  private audioSender: RTCRtpSender | null = null;
  private closed = false;
  /** Назва останньої помилки доступу до мікрофона (NotAllowedError, NotFoundError…). */
  lastMicError: string | null = null;
  /** Назва помилки камери, якщо відео запитували, але отримати не вдалося. */
  lastCamError: string | null = null;

  constructor(
    iceServers: RTCIceServer[],
    private handlers: PeerHandlers,
  ) {
    this.pc = new RTCPeerConnection({ iceServers });
    this.pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.handlers.onRemoteStream(stream);
    };
    this.pc.onconnectionstatechange = () => {
      if (!this.closed) this.handlers.onConnectionState(this.pc.connectionState);
    };
  }

  /**
   * Пробує отримати мікрофон (і камеру, якщо потрібно). Відмова НЕ обриває дзвінок: ми все одно
   * домовляємось про двосторонній аудіоканал (порожній sender), чуємо співрозмовника, а мікрофон
   * можна ввімкнути пізніше через enableMic() (replaceTrack, без повторного узгодження).
   */
  async startLocalMedia(media: CallMedia): Promise<MicResult> {
    try {
      try {
        this.local = await navigator.mediaDevices.getUserMedia({
          audio: media.audio,
          video: media.video,
        });
      } catch (e) {
        // Камеру заборонено/немає: дзвінок лишається аудіо (мікрофон окремо), без відео-треку.
        if (!media.video) throw e;
        this.lastCamError = e instanceof DOMException ? e.name : 'unknown';
        this.local = await navigator.mediaDevices.getUserMedia({ audio: media.audio });
      }
    } catch (e) {
      this.audioSender = this.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      if (media.video) this.pc.addTransceiver('video', { direction: 'recvonly' });
      const name = e instanceof DOMException ? e.name : '';
      this.lastMicError = name || 'unknown';
      return name === 'NotFoundError' || name === 'OverconstrainedError' ? 'none' : 'denied';
    }
    for (const track of this.local.getTracks()) {
      const sender = this.pc.addTrack(track, this.local);
      if (track.kind === 'audio') this.audioSender = sender;
    }
    // Відео-дзвінок без власної камери: хоча б приймаємо відео співрозмовника.
    if (media.video && this.local.getVideoTracks().length === 0) {
      this.pc.addTransceiver('video', { direction: 'recvonly' });
    }
    return 'ok';
  }

  /** Вмикає мікрофон посеред дзвінка (браузер за потреби спитає дозвіл). */
  async enableMic(): Promise<MicResult> {
    if (!this.audioSender) return 'none';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const track = stream.getAudioTracks()[0];
      if (!track) return 'none';
      await this.audioSender.replaceTrack(track);
      this.local = this.local ?? new MediaStream();
      this.local.addTrack(track);
      return 'ok';
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      this.lastMicError = name || 'unknown';
      return name === 'NotFoundError' || name === 'OverconstrainedError' ? 'none' : 'denied';
    }
  }

  async createOffer(): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await this.waitIceComplete();
    return this.pc.localDescription?.sdp ?? '';
  }

  async acceptOffer(offerSdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await this.waitIceComplete();
    return this.pc.localDescription?.sdp ?? '';
  }

  async applyAnswer(answerSdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
  }

  /** Знімок стану для екрана діагностики. Не містить SDP, IP-адрес чи ключів. */
  async getDiagnostics(): Promise<CallDiagnostics> {
    const sdp = this.pc.localDescription?.sdp ?? '';
    const count = (t: string) => (sdp.match(new RegExp(` typ ${t}( |$)`, 'gm')) ?? []).length;
    let pair: string | null = null;
    let bytesIn = 0;
    let bytesOut = 0;
    try {
      const stats = await this.pc.getStats();
      const byId = new Map<string, RTCStats & Record<string, unknown>>();
      stats.forEach((r) => {
        byId.set(r.id, r as RTCStats & Record<string, unknown>);
      });
      byId.forEach((r) => {
        if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') {
          const l = byId.get(String(r.localCandidateId));
          const rm = byId.get(String(r.remoteCandidateId));
          pair = `${String(l?.candidateType ?? '?')}/${String(rm?.candidateType ?? '?')}`;
        }
        if (r.type === 'inbound-rtp' && r.kind === 'audio') bytesIn += Number(r.bytesReceived ?? 0);
        if (r.type === 'outbound-rtp' && r.kind === 'audio') bytesOut += Number(r.bytesSent ?? 0);
      });
    } catch {
      // діагностика не критична
    }
    return {
      connection: this.pc.connectionState,
      ice: this.pc.iceConnectionState,
      gathered: { host: count('host'), srflx: count('srflx'), relay: count('relay') },
      pair,
      bytesIn,
      bytesOut,
    };
  }

  /** Власне відео (для превʼю), якщо камеру отримано. */
  get localVideoStream(): MediaStream | null {
    const tracks = this.local?.getVideoTracks() ?? [];
    return tracks.length ? new MediaStream(tracks) : null;
  }

  get hasCamera(): boolean {
    return (this.local?.getVideoTracks().length ?? 0) > 0;
  }

  setCameraEnabled(on: boolean) {
    for (const t of this.local?.getVideoTracks() ?? []) t.enabled = on;
  }

  setMuted(muted: boolean) {
    for (const t of this.local?.getAudioTracks() ?? []) t.enabled = !muted;
  }

  close() {
    this.closed = true;
    for (const t of this.local?.getTracks() ?? []) t.stop();
    this.local = null;
    this.pc.close();
  }

  private waitIceComplete(): Promise<void> {
    if (this.pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      };
      const onChange = () => {
        if (this.pc.iceGatheringState === 'complete') done();
      };
      const timer = setTimeout(done, ICE_GATHER_TIMEOUT_MS);
      this.pc.addEventListener('icegatheringstatechange', onChange);
    });
  }
}
