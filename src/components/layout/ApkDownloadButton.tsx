'use client';

import { Download } from 'lucide-react';
import { useSyncExternalStore } from 'react';

/** Посилання на останній apk: GitHub Releases, файл завжди називається telegraf.apk. */
const APK_URL =
  process.env.NEXT_PUBLIC_APK_URL ??
  'https://github.com/irtkachenko/Telegraf/releases/latest/download/telegraf.apk';

/**
 * Кнопка «Завантажити додаток» для Android у браузері.
 * У самому додатку (User-Agent містить TelegrafApp) і на інших платформах її не показуємо.
 */
const subscribe = () => () => {};
const isAndroidBrowser = () => {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) && !ua.includes('TelegrafApp');
};

export function ApkDownloadButton() {
  // На сервері false, у браузері реальне значення: без розсинхрону гідрації.
  const show = useSyncExternalStore(subscribe, isAndroidBrowser, () => false);

  if (!show) return null;
  return (
    <a
      href={APK_URL}
      className="inline-flex items-center gap-1.5 rounded-md bg-[#5e6ad2] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#6b7ae0]"
    >
      <Download className="h-3.5 w-3.5" />
      Додаток
    </a>
  );
}
