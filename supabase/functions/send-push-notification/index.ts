// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Resolve the service-role (admin) key.
// Supports the new `SUPABASE_SECRET_KEYS` (JSON: name -> sb_secret_...) format
// with a fallback to the legacy `SUPABASE_SERVICE_ROLE_KEY` env var.
function getServiceRoleKey() {
  const secretKeys = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (secretKeys) {
    try {
      const keys = JSON.parse(secretKeys)
      if (keys && typeof keys === 'object') {
        if (typeof keys.default === 'string' && keys.default) return keys.default
        const first = Object.values(keys).find((v) => typeof v === 'string' && v.length > 0)
        if (first) return first
      }
    } catch {
      // ignore malformed JSON, fall back below
    }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}

// Extract the `role` claim from a JWT payload string.
//
// SECURITY: This helper is NOT itself a signature check. The cryptographic
// validation of the JWT is performed by the Supabase platform because the
// function runs with `verify_jwt = true` (see supabase/config.toml); any token
// with an invalid/forged signature is rejected with 401 before this handler
// executes. We only inspect the already-validated `role` claim here to make
// sure a *signed-in user* JWT (role `authenticated`) can never trigger the
// function — only a genuine service_role caller (the Database Webhook) may.
function getRoleFromToken(token) {
  if (!token) return null
  const part = token.split('.')[1]
  if (!part) return null
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  try {
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
    )
    const parsed = JSON.parse(json)
    return parsed && typeof parsed.role === 'string' ? parsed.role : null
  } catch {
    return null
  }
}

// Determine whether the caller presents a `service_role` token.
//
// Preferred source: `x-supabase-auth`, the platform-injected header carrying
// the verifiably-signed JWT claims when `verify_jwt = true` is set. We fall
// back to the `Authorization` header, whose signature is likewise validated by
// the platform under `verify_jwt = true`. Either way the signature check is the
// platform's job — we only assert the caller role.
function isServiceRoleCaller(req) {
  const sbAuth = req.headers.get('x-supabase-auth')
  if (sbAuth) {
    try {
      const parsed = JSON.parse(sbAuth)
      if (parsed && parsed.role === 'service_role') return true
    } catch {
      // malformed injected header — fall through to Authorization below
    }
  }
  const auth = req.headers.get('authorization') || ''
  return getRoleFromToken(auth.replace(/^Bearer\s+/i, '').trim()) === 'service_role'
}

// ── FCM (Firebase Cloud Messaging, HTTP v1) ─────────────────────────────────
// Секрети функції (supabase secrets set):
//   FCM_SERVICE_ACCOUNT — повний JSON ключа сервісного акаунта Firebase (одним рядком)
//   PUSH_SHOW_SENDER    — "true", щоб показувати ім'я відправника; інакше пуш нейтральний
// Вміст повідомлень наскрізно зашифрований, тому в пуш він НЕ потрапляє ніколи.

const MESSAGE_TTL = '3600s'
const CALL_TTL = '60s'
const CALL_MAX_AGE_MS = 60_000

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function b64url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function signJwt(sa) {
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  )
  const pem = sa.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claim}`))
  return `${header}.${claim}.${b64url(sig)}`
}

let cachedToken = null // { value, exp }

async function getAccessToken(sa) {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.value
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: await signJwt(sa),
    }),
  })
  if (!res.ok) throw new Error(`FCM auth failed: HTTP ${res.status}`)
  const json = await res.json()
  cachedToken = { value: json.access_token, exp: Date.now() + (json.expires_in ?? 3600) * 1000 }
  return cachedToken.value
}

// Повертає { ok } або { ok:false, dead } (dead = токен більше недійсний, його треба видалити).
async function sendFcm(sa, accessToken, message) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    })
    if (res.ok) return { ok: true }
    const err = await res.json().catch(() => ({}))
    const code = err?.error?.details?.find?.((d) => d.errorCode)?.errorCode
    const text = String(err?.error?.message ?? '')
    if (code === 'UNREGISTERED' || res.status === 404) return { ok: false, dead: true }
    if (res.status === 400 && /registration token/i.test(text)) return { ok: false, dead: true }
    if (res.status >= 500 && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1000))
      continue
    }
    console.error(`[PUSH] FCM error HTTP ${res.status}: ${text}`)
    return { ok: false, dead: false }
  }
  return { ok: false, dead: false }
}

async function senderLabel(supabase, senderId) {
  if (Deno.env.get('PUSH_SHOW_SENDER') !== 'true') return null
  const { data } = await supabase.from('users').select('name').eq('id', senderId).single()
  return data?.name || 'Користувач'
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    // Лише виклики з Database Webhook (service_role). Підпис JWT перевіряє платформа (verify_jwt = true).
    if (!isServiceRoleCaller(req)) return jsonResponse({ error: 'Unauthorized' }, 401)

    const saRaw = Deno.env.get('FCM_SERVICE_ACCOUNT')
    if (!saRaw) return jsonResponse({ error: 'FCM_SERVICE_ACCOUNT missing' }, 500)
    const sa = JSON.parse(saRaw)

    const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', getServiceRoleKey())

    // Database Webhook: { type:"INSERT", table:"messages"|"call_signals", record:{...} }
    const body = await req.json()
    if (!(body && body.type === 'INSERT' && body.record)) return jsonResponse({ error: 'Bad payload' }, 400)
    const rec = body.record

    let recipientId = null
    let message = null // частина повідомлення FCM без token

    if (body.table === 'call_signals') {
      // Пуш лише про початок дзвінка (offer) і лише свіжий.
      if (rec.kind !== 'offer') return jsonResponse({ success: true, message: 'Skipped' })
      if (Date.now() - new Date(rec.created_at).getTime() > CALL_MAX_AGE_MS)
        return jsonResponse({ success: true, message: 'Stale' })
      recipientId = rec.to_user
      const name = await senderLabel(supabase, rec.from_user)
      message = {
        notification: { title: name ?? 'Telegraf', body: 'Вхідний дзвінок' },
        data: { type: 'call', callId: String(rec.call_id ?? '') },
        android: {
          priority: 'HIGH',
          ttl: CALL_TTL,
          notification: { channel_id: 'calls', tag: `call-${rec.call_id}`, default_vibrate_timings: true },
        },
      }
    } else {
      const chatId = rec.chat_id
      const senderId = rec.sender_id
      if (!rec.id || !chatId || !senderId) return jsonResponse({ error: 'Missing fields' }, 400)

      const { data: chat } = await supabase
        .from('chats')
        .select('user_id, recipient_id')
        .eq('id', chatId)
        .single()
      if (!chat) return jsonResponse({ error: 'Chat not found' }, 404)

      recipientId = chat.user_id === senderId ? chat.recipient_id : chat.user_id
      if (!recipientId || recipientId === senderId) return jsonResponse({ success: true, message: 'Skipped' })

      const name = await senderLabel(supabase, senderId)
      message = {
        notification: { title: name ?? 'Telegraf', body: 'Нове повідомлення' },
        data: { type: 'message', chatId: String(chatId), messageId: String(rec.id) },
        android: {
          priority: 'HIGH',
          ttl: MESSAGE_TTL,
          // Однаковий tag: нові повідомлення з того самого чату замінюють попереднє сповіщення.
          notification: { channel_id: 'messages', tag: `chat-${chatId}` },
        },
      }
    }

    const { data: tokens } = await supabase.from('user_fcm_tokens').select('token').eq('user_id', recipientId)
    if (!tokens || tokens.length === 0) return jsonResponse({ success: true, message: 'No tokens' })

    const accessToken = await getAccessToken(sa)
    await Promise.allSettled(
      tokens.map(async ({ token }) => {
        const r = await sendFcm(sa, accessToken, { ...message, token })
        if (!r.ok && r.dead) {
          console.log('[PUSH] removing dead FCM token')
          await supabase.from('user_fcm_tokens').delete().eq('token', token)
        }
      })
    )

    return jsonResponse({ success: true })
  } catch (error: any) {
    console.error('[PUSH] error', error?.message)
    return jsonResponse({ error: 'Internal error' }, 500)
  }
})
