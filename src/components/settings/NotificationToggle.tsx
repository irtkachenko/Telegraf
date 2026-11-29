'use client';

import { isIOS, isStandalone } from '@/lib/push';
import { usePushNotifications } from '@/hooks/usePushNotifications';

export function NotificationToggle() {
  const {
    isSupported,
    permission,
    isSubscribed,
    isLoading,
    error,
    subscribe,
    unsubscribe,
  } = usePushNotifications();

  // iOS: Web Push працює лише після «Додати на початковий екран» (iOS 16.4+)
  if (isIOS() && !isStandalone()) {
    return (
      <p className="text-sm text-muted-foreground">
        Щоб отримувати сповіщення на iPhone, додайте застосунок на початковий екран:
        Поділитися → «На початковий екран», потім відкрийте його звідти.
      </p>
    );
  }
  if (!isSupported) {
    return <p className="text-sm text-muted-foreground">Цей браузер не підтримує пуш-сповіщення.</p>;
  }
  if (permission === 'denied') {
    return (
      <p className="text-sm text-muted-foreground">
        Сповіщення заблоковано в налаштуваннях браузера. Дозвольте їх для цього сайту й оновіть сторінку.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={isLoading}
        onClick={isSubscribed ? unsubscribe : subscribe}
        className="rounded-lg border border-white/10 px-4 py-2 text-sm text-white disabled:opacity-50 hover:bg-white/[0.05] transition-colors"
      >
        {isSubscribed ? 'Вимкнути сповіщення' : 'Увімкнути сповіщення'}
      </button>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
