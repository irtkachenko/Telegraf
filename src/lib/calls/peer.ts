import type { CallMedia } from './types';

export interface PeerHandlers {
  onRemoteStream: (stream: MediaStream) => void;
  onConnectionState: (state: RTCPeerConnectionState) => void;
}

const ICE_GATHER_TIMEOUT_MS = 4000;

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
  private closed = false;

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

  /** Запитує мікрофон (і камеру, якщо потрібно) та додає треки у з'єднання. */
  async startLocalMedia(media: CallMedia): Promise<void> {
    this.local = await navigator.mediaDevices.getUserMedia({
      audio: media.audio,
      video: media.video,
    });
    for (const track of this.local.getTracks()) this.pc.addTrack(track, this.local);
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
