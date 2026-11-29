/**
 * WebRTC peer connection helpers.
 * Підтримує аудіо зараз, розширюється на відео через callType.
 */

export type CallType = 'audio' | 'video';

export interface WebRTCConfig {
  iceServers?: RTCIceServer[];
  callType: CallType;
}

const defaultConfig: WebRTCConfig = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
  callType: 'audio',
};

/**
 * Створити RTCPeerConnection зі стандартним STUN-конфігом.
 */
export function createPeerConnection(config: WebRTCConfig = defaultConfig): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers: config.iceServers,
  });
}

/**
 * Створити SDP офер та встановити його як місцевий опис.
 */
export async function createOffer(pc: RTCPeerConnection): Promise<RTCSessionDescriptionInit> {
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  return offer;
}

/**
 * Створити SDP відповідь та встановити як місцевий опис.
 */
export async function createAnswer(pc: RTCPeerConnection): Promise<RTCSessionDescriptionInit> {
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  return answer;
}

/**
 * Встановити віддалений опис (SDP офер/відповідь).
 */
export async function setRemoteDescription(
  pc: RTCPeerConnection,
  sdp: RTCSessionDescriptionInit,
): Promise<void> {
  await pc.setRemoteDescription(sdp);
}

/**
 * Додати ICE-кандидата.
 */
export async function addIceCandidate(
  pc: RTCPeerConnection,
  candidate: RTCIceCandidateInit,
): Promise<void> {
  if (candidate.candidate) {
    await pc.addIceCandidate(candidate);
  }
}

/**
 * Додати локальний стрім до підключення.
 */
export function addStreamToConnection(pc: RTCPeerConnection, stream: MediaStream): void {
  stream.getTracks().forEach((track) => {
    pc.addTrack(track, stream);
  });
}

/**
 * Отримати перший віддалений стрім з підключення.
 */
export function getRemoteStream(pc: RTCPeerConnection): MediaStream | null {
  const receivers = pc.getReceivers();
  const stream = receivers
    .map((r) => r.track)
    .filter(Boolean)
    .map((track) => {
      const ms = new MediaStream([track as MediaStreamTrack]);
      return ms;
    })[0];
  return stream ?? null;
}

/**
 * Закрити підключення та звільнити треки.
 */
export function closeConnection(pc: RTCPeerConnection, stream?: MediaStream): void {
  pc.close();
  if (stream) {
    stream.getTracks().forEach((track) => {
      track.stop();
    });
  }
}
