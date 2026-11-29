'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Підключити один раз у кореневому клієнтському компоненті (наприклад у провайдері).
 * Обробляє навігацію з service worker (тап по пуш-сповіщенні).
 */
export function useServiceWorkerNavigation() {
  const router = useRouter();
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'NAVIGATE' && typeof e.data.url === 'string') {
        router.push(e.data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [router]);
}
