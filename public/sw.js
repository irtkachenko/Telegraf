// ── Install ──────────────────────────────────────────────
self.addEventListener('install', () => {
  self.skipWaiting();
});

// ── Activate ─────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith('telegraf-cache-')).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// ── Push ─────────────────────────────────────────────────
self.addEventListener('push', (event) => {
  event.waitUntil(handlePush(event));
});

async function handlePush(event) {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {
      type: 'generic',
      senderName: 'Telegraf',
      body: event.data ? event.data.text() : '',
    };
  }

  if (data.type !== 'new_message') {
    // Старий/сторонній формат (напр. {title, body, url, chatId}): все одно зберігаємо url,
    // щоб тап по сповіщенню відкривав потрібний чат, а не список чатів.
    return self.registration.showNotification(data.senderName || data.title || 'Telegraf', {
      body: data.body || '',
      icon: '/icons/android/launchericon-192x192.png',
      badge: '/icons/android/launchericon-72x72.png',
      data: { url: data.url || '/chat', chatId: data.chatId || null },
    });
  }

  const { chatId, messageId, senderName, senderAvatar, body, url } = data;
  // Текст повідомлення в пуші не передається (E2EE): лише відправник і кількість непрочитаних.
  const serverCount = Number.isFinite(data.count) && data.count > 0 ? data.count : null;
  const tag = `chat-${chatId}`;

  // Не показувати сповіщення, якщо користувач прямо зараз дивиться цей чат.
  // Виняток iOS/Safari: там кожен пуш МАЄ показати сповіщення, інакше браузер
  // може скасувати підписку.
  const isIOS = /iPad|iPhone|iPod/.test(self.navigator.userAgent);
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const viewingThisChat = windows.some((w) => {
    try {
      return w.visibilityState === 'visible' && w.focused && new URL(w.url).pathname === url;
    } catch {
      return false;
    }
  });
  if (viewingThisChat && !isIOS) return;

  // Лічильник: беремо наявне сповіщення цього чату і збільшуємо
  const existing = await self.registration.getNotifications({ tag });
  const prev = existing[0]?.data;

  // Захист від дубля (повторна доставка того самого пуша)
  // Але push МАЄ завершитись показом сповіщення (інакше Chrome покаже власне «сайт оновлено у фоні»),
  // тому повторно показуємо те саме сповіщення без звуку.
  if (prev?.lastMessageId && prev.lastMessageId === messageId) {
    const same = existing[0];
    return self.registration.showNotification(same.title, {
      body: same.body,
      icon: same.icon,
      badge: same.badge,
      tag,
      silent: true,
      timestamp: same.timestamp,
      lang: 'uk',
      data: prev,
    });
  }

  // Беремо точну кількість із сервера; якщо її немає, рахуємо самі.
  const count = serverCount ?? (prev?.count ?? 0) + 1;
  const notificationBody = count <= 1 ? body || 'Нове повідомлення' : `${count} нових повідомлень`;

  await self.registration.showNotification(senderName, {
    body: notificationBody,
    icon: senderAvatar || '/icons/android/launchericon-192x192.png',
    badge: '/icons/android/launchericon-72x72.png',
    tag, // однаковий tag → нове сповіщення замінює старе
    renotify: true, // знову сповіщає звуком/вібрацією
    timestamp: Date.now(),
    lang: 'uk',
    data: { chatId, url, count, lastMessageId: messageId },
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/chat', self.location.origin);
  const navUrl = target.pathname + target.search;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const sameOrigin = windows.find((w) => new URL(w.url).origin === self.location.origin);

      if (sameOrigin) {
        await sameOrigin.focus();
        // Клієнт сам зробить router.push (без повного перезавантаження)
        sameOrigin.postMessage({ type: 'NAVIGATE', url: navUrl });
        return;
      }

      // Додаток закритий: зберігаємо цільовий URL у IndexedDB, щоб клієнт,
      // після завантаження оболонки, сам перейшов у потрібний чат.
      // Використовуємо ту саму БД/хранилище, що й idb-keyval ('keyval-store' / 'keyval').
      try {
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open('keyval-store', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('keyval');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const tx = db.transaction('keyval', 'readwrite');
        tx.objectStore('keyval').put(navUrl, 'pending_nav');
        await new Promise((resolve, reject) => {
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); reject(tx.error); };
        });
      } catch {
        // Ігноруємо помилки IndexedDB — openWindow все одно відкриє додаток.
      }

      await self.clients.openWindow(target.href);
    })(),
  );
});

// Браузер може ротуувати підписку. Перепідписуємось і оновлюємо на сервері.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const old = event.oldSubscription;
        const sub = await self.registration.pushManager.subscribe(
          old ? old.options : { userVisibleOnly: true },
        );
        await fetch('/api/push/subscribe', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub.toJSON() }),
        });
      } catch {
        /* наступного запуску застосунку хук підписки пересинхронізує */
      }
    })(),
  );
});

// ── Messages from client ─────────────────────────────────
self.addEventListener('message', (event) => {
  if (!(event.data && event.data.type)) return;

  switch (event.data.type) {
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;

    case 'NAVIGATE': {
      // Навігація з сервіс-воркера оброблюється клієнтом (useServiceWorkerNavigation).
      break;
    }

    default:
      break;
  }
});
