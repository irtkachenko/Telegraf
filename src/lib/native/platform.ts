import { Capacitor } from '@capacitor/core';

/** Схема deep link, яку відкриває системний браузер після входу, щоб повернути користувача в додаток. */
export const NATIVE_AUTH_REDIRECT = 'app.telegraf.messenger://auth';

/** true, якщо сторінка відкрита всередині нативного Android-додатка (Capacitor), а не в браузері. */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // ігноруємо: нижче перевіряємо User-Agent
  }
  return navigator.userAgent.includes('TelegrafApp');
}
