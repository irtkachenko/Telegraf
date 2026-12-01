'use client';

import { useRouter, usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { get, del } from 'idb-keyval';

/**
 * Підключити один раз у кореневому клієнтському компоненті (наприклад у провайдері).
 * Обробляє навігацію з service worker (тап по пуш-сповіщенні).
 *
 * Якщо додаток був закритий при тапі по сповіщенні, service worker зберігає
 * цільовий URL у IndexedDB (ключ `pending_nav`). Хук читає його при монтуванні,
 * переходить у потрібний чат і видаляє ключ.
 */
export function useServiceWorkerNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    // Відкладена навігація: додаток був закритий, тепер завантажується оболонка.
    const handleDeferredNav = async () => {
      try {
        const pending = await get<string>('pending_nav');
        if (pending && pathname !== pending) {
          await del('pending_nav');
          router.push(pending);
        }
      } catch {
        // Ігноруємо помилки IndexedDB.
      }
    };
    void handleDeferredNav();

    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'NAVIGATE' && typeof e.data.url === 'string') {
        router.push(e.data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [router, pathname]);
}
