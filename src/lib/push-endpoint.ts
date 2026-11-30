/**
 * Спільні (клієнт + сервер) перевірки push-підписок.
 *
 * Чому це потрібно: endpoint із підписки сервер потім викликає сам (web-push робить POST на цей URL).
 * Якщо дозволити будь-який URL, залогінений користувач зможе змусити сервер ходити куди завгодно (SSRF).
 * Тому приймаємо лише відомі push-сервіси браузерів і лише по https.
 */

const ALLOWED_HOSTS: RegExp[] = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge, Opera, Samsung, Brave (Android/desktop)
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^[a-z0-9-]+\.push\.services\.mozilla\.com$/,
  /^[a-z0-9.-]*push\.apple\.com$/, // Safari / iOS PWA
  /^[a-z0-9.-]+\.notify\.windows\.com$/, // Edge (WNS)
];

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  return ALLOWED_HOSTS.some((re) => re.test(url.hostname));
}

export interface NormalizedSubscription {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
}

const B64URL = /^[A-Za-z0-9_-]{8,256}={0,2}$/;

/**
 * Приймає і `{ subscription: {...} }`, і «голий» результат `PushSubscription.toJSON()`.
 * Повертає лише відомі поля, або null, якщо дані некоректні / endpoint не з білого списку.
 */
export function parseSubscriptionBody(body: unknown): NormalizedSubscription | null {
  if (!body || typeof body !== 'object') return null;
  const raw = (body as { subscription?: unknown }).subscription ?? body;
  if (!raw || typeof raw !== 'object') return null;
  const { endpoint, keys, expirationTime } = raw as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
    expirationTime?: unknown;
  };
  if (!isAllowedPushEndpoint(endpoint)) return null;
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (!(B64URL.test(p256dh) && B64URL.test(auth))) return null;
  return {
    endpoint,
    expirationTime: typeof expirationTime === 'number' ? expirationTime : null,
    keys: { p256dh, auth },
  };
}
