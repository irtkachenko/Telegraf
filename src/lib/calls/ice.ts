const FALLBACK: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302'] }];

/** ICE-сервери (STUN і, якщо налаштовано, TURN) віддає наш сервер лише авторизованим. */
export async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const res = await fetch('/api/ice-servers', { cache: 'no-store' });
    if (!res.ok) return FALLBACK;
    const data = (await res.json()) as { iceServers?: RTCIceServer[] };
    return data.iceServers?.length ? data.iceServers : FALLBACK;
  } catch {
    return FALLBACK;
  }
}
