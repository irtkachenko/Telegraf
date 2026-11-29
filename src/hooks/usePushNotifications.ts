'use client';

import { useCallback, useEffect, useState } from 'react';
import { urlBase64ToUint8Array } from '@/lib/push';

type PushState = {
  isSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  isSubscribed: boolean;
  isLoading: boolean;
  error: string | null;
};

async function getRegistration() {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return navigator.serviceWorker.ready;
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

async function sendToServer(sub: PushSubscription) {
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sub.toJSON()),
  });
  console.log('[push] /api/push/subscribe response status:', res.status);
  if (!res.ok) throw new Error('Не вдалося зберегти підписку на сервері');
}

export function usePushNotifications() {
  const [state, setState] = useState<PushState>({
    isSupported: false,
    permission: 'unsupported',
    isSubscribed: false,
    isLoading: true,
    error: null,
  });

  // Початковий стан + тиха пересинхронізація (оновлює last_used_at, лікує зміну акаунта на пристрої)
  useEffect(() => {
    (async () => {
      const supported =
        'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      if (!supported) {
        console.log('[push] Push API not supported in this browser');
        setState((s) => ({ ...s, isLoading: false }));
        return;
      }
      console.log('[push] Push API supported; registering service worker...');
      try {
        const reg = await getRegistration();
        console.log('[push] Service worker registered:', reg.scope);
        const sub = await reg.pushManager.getSubscription();
        console.log(
          '[push] Existing subscription:',
          sub ? sub.endpoint : null,
          '| Notification.permission:',
          Notification.permission,
        );
        if (sub && Notification.permission === 'granted') await sendToServer(sub);
        setState({
          isSupported: true,
          permission: Notification.permission,
          isSubscribed: !!sub,
          isLoading: false,
          error: null,
        });
      } catch (e) {
        setState((s) => ({ ...s, isSupported: true, isLoading: false, error: (e as Error).message }));
      }
    })();
  }, []);

  // ВАЖЛИВО: викликати лише з обробника кліку/тапу (iOS і Chrome вимагають user gesture)
  const subscribe = useCallback(async () => {
    setState((s) => ({ ...s, isLoading: true, error: null }));
    try {
      console.log('[push] Requesting notification permission...');
      const permission = await Notification.requestPermission();
      console.log('[push] Notification.permission result:', permission);
      if (permission !== 'granted') {
        setState((s) => ({ ...s, permission, isLoading: false }));
        return false;
      }
      const reg = await getRegistration();
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
        }));
      console.log('[push] Subscribed, endpoint:', sub.endpoint);
      await sendToServer(sub);
      setState((s) => ({ ...s, permission, isSubscribed: true, isLoading: false }));
      return true;
    } catch (e) {
      setState((s) => ({ ...s, isLoading: false, error: (e as Error).message }));
      return false;
    }
  }, []);

  const unsubscribe = useCallback(async () => {
    setState((s) => ({ ...s, isLoading: true, error: null }));
    try {
      const reg = await getRegistration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setState((s) => ({ ...s, isSubscribed: false, isLoading: false }));
    } catch (e) {
      setState((s) => ({ ...s, isLoading: false, error: (e as Error).message }));
    }
  }, []);

  return { ...state, subscribe, unsubscribe };
}
