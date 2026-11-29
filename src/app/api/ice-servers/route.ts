import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * ICE-сервери для WebRTC-дзвінків. TURN (необов'язковий) налаштовується змінними середовища
 * на сервері, щоб його облікові дані не потрапляли у клієнтський код:
 *   TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
 *   TURN_USERNAME=...   TURN_CREDENTIAL=...
 * Віддаємо лише авторизованим користувачам (щоб ніхто сторонній не користувався вашим TURN).
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const iceServers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302'] }];

  const turnUrls = (process.env.TURN_URLS ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  const username = process.env.TURN_USERNAME;
  const credential = process.env.TURN_CREDENTIAL;
  if (turnUrls.length > 0 && username && credential) {
    iceServers.push({ urls: turnUrls, username, credential });
  }

  return NextResponse.json({ iceServers }, { headers: { 'Cache-Control': 'no-store' } });
}
