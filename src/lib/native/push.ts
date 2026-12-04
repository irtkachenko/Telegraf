'use client';

import { createClient } from '@/lib/supabase/client';
import { isNativeApp } from './platform';

const TOKEN_KEY = 'telegraf.fcm-token';

function rememberToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // сховище може бути недоступне: токен просто не запам'ятається
  }
}

function savedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Прибирає токен цього пристрою на сервері (виклик перед виходом з акаунта). Помилки ігноруються. */
export async function unregisterPush(): Promise<void> {
  if (!isNativeApp()) return;
  const token = savedToken();
  if (!token) return;
  try {
    const db = createClient();
    await db?.rpc('rpc_unregister_fcm_token', { p_token: token });
    rememberToken(null);
  } catch {
    // токен зникне сам, коли FCM визнає його недійсним
  }
}

/**
 * Реєструє пристрій у FCM і зберігає токен на сервері. Повертає функцію, що знімає слухачі.
 * `onOpen` викликається, коли користувач торкнувся сповіщення (chatId відомий для повідомлень).
 */
export async function setupPush(onOpen: (target: { chatId?: string; type?: string }) => void) {
  const { PushNotifications } = await import('@capacitor/push-notifications');

  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
    perm = await PushNotifications.requestPermissions();
  }
  if (perm.receive !== 'granted') return () => {};

  // Канали мають збігатися з channel_id, який шле сервер (supabase/functions/send-push-notification).
  await PushNotifications.createChannel({
    id: 'messages',
    name: 'Повідомлення',
    importance: 4,
    visibility: 0,
    vibration: true,
  });
  await PushNotifications.createChannel({
    id: 'calls',
    name: 'Дзвінки',
    importance: 5,
    visibility: 1,
    vibration: true,
  });

  const subs = await Promise.all([
    PushNotifications.addListener('registration', async ({ value }) => {
      const db = createClient();
      const { error } = (await db?.rpc('rpc_register_fcm_token', { p_token: value })) ?? {};
      if (!error) rememberToken(value);
    }),
    PushNotifications.addListener('pushNotificationActionPerformed', (e) => {
      const data = (e.notification?.data ?? {}) as { chatId?: string; type?: string };
      onOpen({ chatId: data.chatId, type: data.type });
    }),
  ]);

  await PushNotifications.register();
  return () => {
    for (const s of subs) void s.remove();
  };
}
