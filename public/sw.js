const CACHE_NAME = 'telegraf-cache-v10';

// \u2191 Push ─────────────────────────────────────────────────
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
  const targetUrl = notificationData.url ? '/chat/' + chatId : '/chat';

  const badgeCount = typeof notificationData.badgeCount === 'number' ? notificationData.badgeCount : undefined;

  // Absolute URLs for icons are required by Android OS for background heads-up notifications
  const origin = self.location.origin;
  const iconUrl = new URL('/icons/android/launchericon-192x192.png', origin).href;
  const badgeUrl = new URL('/icons/android/launchericon-96x96.png', origin).href;

  // Unique tag per message + requireInteraction force Android OS to wake up
  // and trigger a high-priority Heads-Up Popup banner even on lockscreen.
  const notificationTag = messageId ? 'msg-' + messageId : 'msg-' + Date.now();

  const options = {
    body: notificationData.body || '\u041d\u043e\u0432\u043e\u0440\u043e\u043a\u0430\u0439\u0439 \u043e\u043f\u043e\u0434\u043e\u0436\u0435\u043d\u0438\u0438',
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
    .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.focus();
          client.postMessage({
            type: 'NAVIGATE_TO_CHAT',
            url: targetUrl,
            chatId: chatId,
          });
          return;
        }
      }
    });

  event.waitUntil(promiseChain);
});

// \u2191 Notification click ───────────────────────────────────
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const chatId = event.notification.data?.chatId;
  const targetUrl = event.notification.data?.url ? '/chat/' + chatId : '/chat';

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
    });

  event.waitUntil(promiseChain);
});

});