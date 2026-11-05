const CACHE_NAME = 'telegraf-cache-v11';

// ── Install ──────────────────────────────────────────────
self.addEventListener('install', () => {
  self.skipWaiting();
});

// ── Activate ─────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('telegraf-cache-'))
          .map((key) => caches.delete(key)),
      ),
    ).then(() => self.clients.claim()),
  );
});

// ── Fetch (offline caching) ────────────────────────────────
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Only handle same-origin requests.
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first with cached shell fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match('/')),
        ),
    );
    return;
  }

  // Static assets: cache-first.
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.webp') ||
    url.pathname.endsWith('.ico')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        });
      }),
    );
  }
});


// ── Badge helpers ────────────────────────────────────────
async function updateBadgeFromNotifications(badgeCountOverride) {
  try {
    let count = badgeCountOverride;
    if (typeof count !== 'number') {
      const notifications = await self.registration.getNotifications();
      count = notifications.length;
    }
    if ('setAppBadge' in self.navigator) {
      if (count > 0) {
        await self.navigator.setAppBadge(count);
      } else {
        await self.navigator.clearAppBadge();
      }
    }
  } catch (e) {
    console.error('[SW] Error updating badge:', e);
  }
}

async function clearBadge() {
  try {
    if ('clearAppBadge' in self.navigator) {
      await self.navigator.clearAppBadge();
    } else if ('setAppBadge' in self.navigator) {
      await self.navigator.setAppBadge(0);
    }
  } catch (e) {
    console.error('[SW] Error clearing badge:', e);
  }
}

/** Broadcast a message to every controlled window/tab. */
async function broadcastToClients(message) {
  const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
  for (const client of windowClients) {
    client.postMessage(message);
  }
}

// ── App-activity flag ─────────────────────────────────────
// Tracked from the client so we can suppress the OS-level system notification
// (the "шторка" / shade banner) while the app is actively in the foreground.
// When the app is open the message is already delivered in-app via realtime +
// the in-app banner, so raising a system notification too would be redundant.
let appActive = false;

/** True when the app is in the foreground and should handle messages in-app. */
function isAppActive() {
  if (appActive) return true;

  // Fallback: if any of our controlled windows/tabs claim focus we treat the
  // app as active too, even before the client has posted its state.
  try {
    return self.clients
      .matchAll({ type: 'window', includeUncontrolled: false })
      .some((client) => client.focused === true);
  } catch {
    return false;
  }
}

// ── Push ─────────────────────────────────────────────────
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let notificationData;
  try {
    notificationData = event.data.json();
  } catch (err) {
    console.error('[SW] Failed to parse push payload:', err);
    return;
  }

  const chatId = notificationData.chatId;
  const messageId = notificationData.messageId;
  const targetUrl = notificationData.url || (chatId ? `/chat/${chatId}` : '/chat');

  const badgeCount = typeof notificationData.badgeCount === 'number' ? notificationData.badgeCount : undefined;

  // When the app is active, DO NOT raise a system-level notification — the
  // message is delivered in-app (realtime + in-app banner) anyway. We still
  // update the badge/unread counter and notify the open client(s).
  if (isAppActive()) {
    event.waitUntil(updateBadgeFromNotifications(badgeCount).then(() =>
      broadcastToClients({ type: 'INCREMENT_BADGE', count: badgeCount }),
    ));
    return;
  }

  // Absolute URLs for icons are required by Android OS for background heads-up notifications
  const origin = self.location.origin;
  const iconUrl = new URL('/icons/android/launchericon-192x192.png', origin).href;
  const badgeUrl = new URL('/icons/android/launchericon-96x96.png', origin).href;

  // Unique tag per message + requireInteraction force Android OS to wake up
  // and trigger a high-priority Heads-Up Popup banner even on lockscreen.
  const notificationTag = messageId ? `msg-${messageId}` : `msg-${Date.now()}`;

  const options = {
    body: notificationData.body || 'Нове повідомлення',
    icon: iconUrl,
    badge: badgeUrl,
    data: {
      url: targetUrl,
      chatId: chatId,
      messageId: messageId,
    },
    tag: notificationTag,
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 100, 300, 100, 300],
    timestamp: Date.now(),
    silent: false,
  };

  const promiseChain = self.registration
    .showNotification(notificationData.title || 'Telegraf', options)
    .then(() => updateBadgeFromNotifications(badgeCount))
    .then(() => broadcastToClients({ type: 'INCREMENT_BADGE', count: badgeCount }));

  event.waitUntil(promiseChain);
});

// ── Notification click ───────────────────────────────────
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const chatId = event.notification.data?.chatId;
  const targetUrl = event.notification.data?.url || (chatId ? `/chat/${chatId}` : '/chat');

  const promiseChain = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(async (windowClients) => {
      // 1. If an open window/tab exists, focus it and tell Next.js router to push to the target chat
      for (const client of windowClients) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'NAVIGATE_TO_CHAT',
            url: targetUrl,
            chatId: chatId,
          });
          return;
        }
      }

      // 2. If app is closed, open a new window directly to the target chat URL
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
    .then(() => updateBadgeFromNotifications());

  event.waitUntil(promiseChain);
});

// ── Notification close (swipe away) ──────────────────────
self.addEventListener('notificationclose', (event) => {
  event.waitUntil(updateBadgeFromNotifications());
});

// ── Messages from client ─────────────────────────────────
self.addEventListener('message', (event) => {
  if (!event.data || !event.data.type) return;

  switch (event.data.type) {
    case 'APP_ACTIVE':
      // The client tells us whether it is currently open/focused so we can
      // suppress the OS-level system notification in the `push` handler.
      appActive = event.data.active === true;
      break;

    case 'SKIP_WAITING':
      self.skipWaiting();
      break;

    case 'CLEAR_NOTIFICATIONS':
      event.waitUntil(
        self.registration.getNotifications().then((notifications) => {
          for (const notification of notifications) {
            if (!event.data.chatId || notification.data?.chatId === event.data.chatId) {
              notification.close();
            }
          }
          return updateBadgeFromNotifications();
        }),
      );
      break;

    case 'RESET_BADGE':
      event.waitUntil(
        self.registration.getNotifications().then((notifications) => {
          for (const notification of notifications) {
            notification.close();
          }
          return clearBadge();
        }),
      );
      break;

    default:
      break;
  }
});