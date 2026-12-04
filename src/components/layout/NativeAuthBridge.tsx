'use client';

import { useEffect } from 'react';
import { isNativeApp, NATIVE_AUTH_REDIRECT } from '@/lib/native/platform';

/**
 * Повертає вхід через Google (який іде в системному браузері) назад у WebView додатка.
 * Браузер завершує вхід і відкриває deep link app.telegraf.messenger://auth?code=...;
 * тут цей код передаємо на /auth/callback ВЖЕ всередині додатка, де лежить PKCE-верифікатор,
 * тож сесія з'являється саме в додатку, а не в Chrome.
 */
export default function NativeAuthBridge() {
  useEffect(() => {
    if (!isNativeApp()) return;
    let remove: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const [{ App }, { Browser }] = await Promise.all([
        import('@capacitor/app'),
        import('@capacitor/browser'),
      ]);

      const handle = (rawUrl: string) => {
        if (!rawUrl.startsWith(NATIVE_AUTH_REDIRECT)) return;
        Browser.close().catch(() => {});
        const query = rawUrl.split('?')[1]?.split('#')[0] ?? '';
        const params = new URLSearchParams(query);
        const code = params.get('code');
        window.location.href = code
          ? `/auth/callback?code=${encodeURIComponent(code)}`
          : '/auth/auth-code-error';
      };

      const sub = await App.addListener('appUrlOpen', (e) => handle(e.url));
      if (cancelled) {
        sub.remove();
        return;
      }
      remove = () => sub.remove();

      // Додаток могли запустити з нуля саме цим посиланням.
      const launch = await App.getLaunchUrl();
      if (launch?.url) handle(launch.url);
    })().catch(() => {});

    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);

  return null;
}
