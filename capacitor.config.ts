import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Нативна оболонка (Android). Інтерфейс НЕ вбудований у додаток: WebView відкриває задеплоєний сайт
 * (server.url), тож оновлення чату виходять через Vercel без нової збірки apk.
 * Нова збірка потрібна лише для нативних змін (плагіни, дозволи, іконка). Див. docs/ANDROID.md.
 *
 * Зміна SITE_URL: `CAP_SITE_URL=https://інший-домен pnpm android:sync`.
 */
const SITE_URL = process.env.CAP_SITE_URL ?? 'https://telegraf-navy.vercel.app';

const config: CapacitorConfig = {
  appId: 'app.telegraf.messenger',
  appName: 'Telegraf',
  // Мінімальна заглушка на випадок, якщо сайт недоступний; реальний UI береться з server.url.
  webDir: 'capacitor-www',
  server: {
    url: SITE_URL,
    cleartext: false,
    androidScheme: 'https',
  },
  android: {
    // Позначка в User-Agent: сайт і сервер відрізняють додаток від браузера (кнопка завантаження apk).
    appendUserAgent: 'TelegrafApp',
    allowMixedContent: false,
    // Відлагодження WebView (chrome://inspect) лише у debug-збірках.
    webContentsDebuggingEnabled: false,
  },
};

export default config;
