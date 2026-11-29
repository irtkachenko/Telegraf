import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const CF_TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys';
const STUN_FALLBACK: RTCIceServer = { urls: ['stun:stun.l.google.com:19302'] };

/**
 * Cloudflare Realtime TURN: тимчасові облікові дані (ttl 24 год) на кожен запит.
 * Потрібні змінні CF_TURN_KEY_ID та CF_TURN_API_TOKEN (лише на сервері).
 * Порт 53 браузери блокують, а без trickle ICE він викликає таймаути, тому прибираємо його.
 */
async function cloudflareIceServers(): Promise<RTCIceServer[] | null> {
  const keyId = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_API_TOKEN;
  if (!(keyId && token)) return null;
  try {
    const res = await fetch(`${CF_TURN_API}/${keyId}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 86400 }),
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { iceServers?: RTCIceServer[] };
    const servers = (data.iceServers ?? [])
      .map((s) => ({
        ...s,
        urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => !/:53(\?|$)/.test(u)),
      }))
      .filter((s) => s.urls.length > 0);
    return servers.length > 0 ? servers : null;
  } catch {
    return null;
  }
}

/**
 * ICE-сервери для WebRTC-дзвінків. Віддаємо лише авторизованим (щоб ніхто сторонній не
 * користувався нашим TURN). Порядок: Cloudflare TURN (якщо налаштовано) → власний TURN зі
 * змінних TURN_URLS/TURN_USERNAME/TURN_CREDENTIAL → лише STUN.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const headers = { 'Cache-Control': 'no-store' };

  const cf = await cloudflareIceServers();
  if (cf) return NextResponse.json({ iceServers: cf }, { headers });

  const iceServers: RTCIceServer[] = [STUN_FALLBACK];
  const turnUrls = (process.env.TURN_URLS ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  const username = process.env.TURN_USERNAME;
  const credential = process.env.TURN_CREDENTIAL;
  if (turnUrls.length > 0 && username && credential) {
    iceServers.push({ urls: turnUrls, username, credential });
  }
  return NextResponse.json({ iceServers }, { headers });
}
