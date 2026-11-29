/**
 * Медіа-утиліти для WebRTC-звінків.
 * Отримання локального стріму,ミュт, вибір пристроїв.
 */

export type MediaConstraints = {
  audio: boolean;
  video: boolean;
};

/**
 * Отримати локальний медіа-стрім (аудіо + опціонально відео).
 */
export async function getLocalStream(constraints: MediaConstraints): Promise<MediaStream> {
  return await navigator.mediaDevices.getUserMedia(constraints);
}

/**
 *ミュт/розミュт аудіо-треку в стрімі.
 */
export function setAudioEnabled(stream: MediaStream, enabled: boolean): void {
  stream.getAudioTracks().forEach((track) => {
    track.enabled = enabled;
  });
}

/**
 * Включити/виключити відео-трек у стрімі.
 */
export function setVideoEnabled(stream: MediaStream, enabled: boolean): void {
  stream.getVideoTracks().forEach((track) => {
    track.enabled = enabled;
  });
}

/**
 * Отримати список доступних аудіо/відео пристроїв.
 */
export async function getMediaDevices(): Promise<MediaDeviceInfo[]> {
  return await navigator.mediaDevices.enumerateDevices();
}

/**
 * Перемкнути вихідний аудіо-пристрій (наприклад, гучномовний / динамик).
 */
export async function setSinkId(
  element: HTMLAudioElement | HTMLVideoElement,
  deviceId: string,
): Promise<void> {
  if ('setSinkId' in element) {
    await (element as HTMLAudioElement).setSinkId(deviceId);
  }
}
