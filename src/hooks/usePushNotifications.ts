'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { urlBase64ToUint8Array } from '@/lib/push';
import { derivePushStatus, type PushStatus } from '@/lib/push-status';

/**
 * Push-сповіщення: ОДИН спільний стан на весь застосунок (а не окремий на кожен компонент).
 *
 * Правила:
 *  - Дозвіл просимо ПЕРШИМ і лише з обробника кліку. Поки дозволу немає, на сервер нічого не йде.
 *  - Підписка зберігається на сервері ТІЛЬКИ після дозволу й успішної підписки в браузері.
 *  - «Увімкнено» = дозвіл + підписка в браузері + підтвердження сервера (GET). Якщо збереження
 *    не підтвердилось, підписка в браузері відкочується.
 *  - reconcile() звіряє всі три місця і лікує розсинхрон; викликається при старті, при поверненні
 *    у вкладку, при зміні дозволу та ПЕРЕД кожною дією користувача.
 */

const ENDPOINT_KEY = 'telegraf:push-endpoint';
const API = '/api/push/subscribe';

interface Snapshot {
  ready: boolean;
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  hasSubscription: boolean;
  serverHasEndpoint: boolean | null;
  busy: boolean;
  error: string | null;
}

const INITIAL: Snapshot = {
  ready: false,
  supported: false,
  permission: 'unsupported',
  hasSubscription: false,
  serverHasEndpoint: null,
  busy: false,
  error: null,
};

let snap: Snapshot = INITIAL;
const listeners = new Set<() => void>();
let initialized = false;

function set(patch: Partial<Snapshot>) {
  snap = { ...snap, ...patch };
  for (const l of listeners) l();
}

function supportedNow() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function readStored(): string | null {
  try {
    return localStorage.getItem(ENDPOINT_KEY);
  } catch {
    return null;
  }
}

function writeStored(endpoint: string | null) {
  try {
    if (endpoint) localStorage.setItem(ENDPOINT_KEY, endpoint);
    else localStorage.removeItem(ENDPOINT_KEY);
  } catch {
    /* сховище може бути недоступним */
  }
}

async function getRegistration() {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

/** Чи є цей endpoint на сервері для поточного користувача. null = не вдалося дізнатись. */
async function serverHas(endpoint: string): Promise<boolean | null> {
  try {
    const res = await fetch(`${API}?endpoint=${encodeURIComponent(endpoint)}`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { matchedEndpoint?: boolean };
    return json.matchedEndpoint === true;
  } catch {
    return null;
  }
}

async function serverSave(sub: PushSubscription): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(API, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON() }),
    });
    if (res.ok) return { ok: true, message: '' };
    const detail = (await res.json().catch(() => null)) as { error?: string } | null;
    return {
      ok: false,
      message: `Не вдалося зберегти підписку на сервері (${res.status}${detail?.error ? `: ${detail.error}` : ''})`,
    };
  } catch {
    return { ok: false, message: 'Немає зв’язку із сервером. Спробуйте ще раз.' };
  }
}

async function serverDelete(endpoint: string): Promise<boolean> {
  try {
    const res = await fetch(`${API}?endpoint=${encodeURIComponent(endpoint)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    return res.ok;
  } catch {
    return false;
  }
}
function sameKey(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  if (x.length !== b.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== b[i]) return false;
  return true;
}

/**
 * pushManager.subscribe іноді падає з AbortError «Registration failed - push service error»:
 * браузер не достукався до свого push-сервісу (FCM у Chrome/Edge, Mozilla у Firefox).
 * Часто це разовий збій або «застрягла» стара підписка, тож прибираємо її і пробуємо ще раз.
 */
async function subscribeWithRetry(
  reg: ServiceWorkerRegistration,
  appKey: Uint8Array<ArrayBuffer>,
): Promise<PushSubscription> {
  const opts = { userVisibleOnly: true, applicationServerKey: appKey };
  try {
    return await reg.pushManager.subscribe(opts);
  } catch (first) {
    const stale = await reg.pushManager.getSubscription().catch(() => null);
    if (stale) await stale.unsubscribe().catch(() => false);
    await new Promise((r) => setTimeout(r, 1200));
    try {
      return await reg.pushManager.subscribe(opts);
    } catch (second) {
      throw new Error(describeSubscribeError(second ?? first));
    }
  }
}

/** Пояснення помилки підписки зрозумілою мовою (замість «push service error»). */
export function describeSubscribeError(e: unknown): string {
  const name = e instanceof DOMException || e instanceof Error ? e.name : '';
  const msg = e instanceof Error ? e.message : String(e ?? '');
  if (name === 'NotAllowedError') {
    return 'Браузер заборонив сповіщення для цього сайту. Дозвольте їх у налаштуваннях сайту.';
  }
  if (name === 'AbortError' || /push service/i.test(msg)) {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isBrave = typeof navigator !== 'undefined' && 'brave' in navigator;
    if (isBrave) {
      return 'Brave блокує push-сервіс. Увімкніть «Use Google services for push messaging» у brave://settings/privacy і спробуйте ще раз.';
    }
    if (/OPR\/|Vivaldi|YaBrowser/i.test(ua)) {
      return 'Цей браузер не підтримує push-сервіс Google. Спробуйте Chrome, Edge або Firefox.';
    }
    return 'Браузер не зміг підключитися до свого push-сервісу. Перевірте інтернет, вимкніть VPN чи блокувальник реклами для сайту, не використовуйте режим інкогніто і спробуйте ще раз.';
  }
  if (name === 'InvalidStateError') {
    return 'Сервіс сповіщень ще не готовий. Оновіть сторінку і спробуйте ще раз.';
  }
  return msg || 'Не вдалося увімкнути сповіщення';
}

/** Звіряє дозвіл, підписку браузера й підписку на сервері; лікує розсинхрон. */
export async function reconcilePush(): Promise<void> {
  if (!supportedNow()) {
    set({ ready: true, supported: false, permission: 'unsupported' });
    return;
  }
  const permission = Notification.permission;
  const stored = readStored();

  let sub: PushSubscription | null = null;
  try {
    const reg = await getRegistration();
    sub = await reg.pushManager.getSubscription();
  } catch {
    /* SW ще не готовий: нижче покажемо «вимкнено» */
  }

  // Дозволу немає або його відкликали: підписки не повинно бути ніде.
  if (permission !== 'granted') {
    if (stored) {
      await serverDelete(stored);
      writeStored(null);
    }
    if (sub) await sub.unsubscribe().catch(() => false);
    set({
      ready: true,
      supported: true,
      permission,
      hasSubscription: false,
      serverHasEndpoint: false,
    });
    return;
  }

  // Прибрати «осиротілий» endpoint (браузер перевипустив підписку).
  if (stored && (!sub || stored !== sub.endpoint)) {
    await serverDelete(stored);
    writeStored(null);
  }

  if (!sub) {
    set({
      ready: true,
      supported: true,
      permission,
      hasSubscription: false,
      serverHasEndpoint: false,
    });
    return;
  }

  let onServer = await serverHas(sub.endpoint);
  if (onServer === false) {
    // У браузері підписка є, а на сервері немає: тихо відновлюємо.
    const saved = await serverSave(sub);
    onServer = saved.ok ? await serverHas(sub.endpoint) : false;
  }
  if (onServer === true) writeStored(sub.endpoint);
  set({
    ready: true,
    supported: true,
    permission,
    hasSubscription: true,
    serverHasEndpoint: onServer,
  });
}

/** Увімкнути. Викликати ЛИШЕ з обробника кліку/тапу (вимога iOS і Chrome). */
export async function enablePush(): Promise<boolean> {
  if (snap.busy || !supportedNow()) return false;
  set({ busy: true, error: null });
  try {
    // 1) Дозвіл просимо першим, одразу в жесті, до будь-яких мережевих викликів.
    if (Notification.permission === 'default') {
      const result = await Notification.requestPermission();
      if (result !== 'granted') {
        await reconcilePush();
        return false;
      }
    } else if (Notification.permission === 'denied') {
      await reconcilePush();
      return false;
    }

    // 2) Дозвіл є. Звіряємо стан у браузері й на сервері.
    await reconcilePush();

    // 3) Підписка в браузері.
    const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!key) throw new Error('Не налаштовано NEXT_PUBLIC_VAPID_PUBLIC_KEY');
    const reg = await getRegistration();
    const appKey = urlBase64ToUint8Array(key);
    let existing = await reg.pushManager.getSubscription();
    // Підписку, створену з іншим VAPID-ключем, сервер не зможе використати: пересоздаємо.
    if (existing && !sameKey(existing.options.applicationServerKey, appKey)) {
      await existing.unsubscribe().catch(() => false);
      existing = null;
    }
    const sub = existing ?? (await subscribeWithRetry(reg, appKey));

    // 4) Збереження на сервері та перевірка, що воно справді там.
    const saved = await serverSave(sub);
    if (!saved.ok) {
      if (!existing) await sub.unsubscribe().catch(() => false);
      throw new Error(saved.message);
    }
    if ((await serverHas(sub.endpoint)) !== true) {
      if (!existing) await sub.unsubscribe().catch(() => false);
      throw new Error('Сервер не підтвердив збереження підписки. Спробуйте ще раз.');
    }
    writeStored(sub.endpoint);
    await reconcilePush();
    return true;
  } catch (e) {
    set({ error: e instanceof Error ? e.message : 'Не вдалося увімкнути сповіщення' });
    await reconcilePush().catch(() => {});
    return false;
  } finally {
    set({ busy: false });
  }
}

/** Вимкнути на цьому пристрої: спершу сервер, потім браузер. */
export async function disablePush(): Promise<boolean> {
  if (snap.busy || !supportedNow()) return false;
  set({ busy: true, error: null });
  try {
    await reconcilePush();
    const reg = await getRegistration();
    const sub = await reg.pushManager.getSubscription();
    const endpoint = sub?.endpoint ?? readStored();
    if (endpoint && !(await serverDelete(endpoint))) {
      throw new Error('Не вдалося видалити підписку на сервері. Спробуйте ще раз.');
    }
    if (sub) await sub.unsubscribe();
    writeStored(null);
    await reconcilePush();
    return true;
  } catch (e) {
    set({ error: e instanceof Error ? e.message : 'Не вдалося вимкнути сповіщення' });
    return false;
  } finally {
    set({ busy: false });
  }
}

function init() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  void reconcilePush();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void reconcilePush();
  });
  // Користувач може змінити дозвіл у налаштуваннях, не закриваючи застосунок.
  navigator.permissions
    ?.query({ name: 'notifications' })
    .then((p) => {
      p.onchange = () => void reconcilePush();
    })
    .catch(() => {});
}

function subscribeStore(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePushNotifications() {
  const s = useSyncExternalStore(
    subscribeStore,
    () => snap,
    () => INITIAL,
  );
  useEffect(() => {
    init();
  }, []);

  const status: PushStatus = derivePushStatus({
    supported: s.supported,
    permission: s.permission,
    hasSubscription: s.hasSubscription,
    serverHasEndpoint: s.serverHasEndpoint,
  });

  const subscribe = useCallback(() => enablePush(), []);
  const unsubscribe = useCallback(() => disablePush(), []);

  return {
    status,
    isSupported: s.supported,
    permission: s.permission,
    isSubscribed: status === 'on',
    isLoading: s.busy || !s.ready,
    error: s.error,
    subscribe,
    unsubscribe,
    refresh: reconcilePush,
  };
}
