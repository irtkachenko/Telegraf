'use client';

import { Bell, BellOff, BellRing, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { isIOS, isStandalone } from '@/lib/push';

/**
 * Кнопка-дзвіночок у навбарі для увімкнення/вимкнення фонових пуш-сповіщень.
 * Викликає subscribe()/unsubscribe() лише по тапу користувача (user gesture),
 * що обов'язково для iOS і Chrome.
 */
export function NotificationButton() {
  const {
    isSupported,
    permission,
    isSubscribed,
    isLoading,
    error,
    subscribe,
    unsubscribe,
  } = usePushNotifications();
  const [hint, setHint] = useState<string | null>(null);

  const iosNeedsInstall = isIOS() && !isStandalone();

  // Приховуємо тільки якщо push неможливий у принципі.
  // На iOS без встановленого PWA показуємо кнопку з підказкою.
  if (!isSupported && !iosNeedsInstall) return null;

  const handleClick = async () => {
    setHint(null);

    if (iosNeedsInstall) {
      setHint(
        'Додайте застосунок на початковий екран: Поділитися → «На початковий екран», і відкрийте його звідти.',
      );
      return;
    }
    if (permission === 'denied') {
      setHint(
        'Сповіщення заблоковані. Дозвольте їх у налаштуваннях браузера або застосунку.',
      );
      return;
    }
    if (isSubscribed) {
      await unsubscribe();
      toast('Сповіщення вимкнено.');
      return;
    }
    const ok = await subscribe(); // викликається прямо з тапу — обов'язково user gesture
    if (ok) {
      toast('Сповіщення увімкнено.');
    }
  };

  const Icon = permission === 'denied' ? BellOff : isSubscribed ? BellRing : Bell;
  const needsAttention = !isSubscribed && permission !== 'denied';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleClick}
        disabled={isLoading}
        aria-label={
          isSubscribed ? 'Вимкнути сповіщення' : 'Увімкнути сповіщення'
        }
        title={
          isSubscribed
            ? 'Вимкнути сповіщення'
            : 'Увімкнути сповіщення'
        }
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-transparent hover:bg-white/[0.08] hover:border-white/10 disabled:opacity-50 disabled:pointer-events-none transition-colors"
      >
        {isLoading ? (
          <LoaderCircle className="h-5 w-5 shrink-0 text-white animate-spin" />
        ) : (
          <Icon className="h-5 w-5 text-white" />
        )}
        {needsAttention && !isLoading && (
          <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-500 border-2 border-[#0e1621]" />
        )}
      </button>

      {(hint || error) && (
        <div
          role="status"
          aria-live="polite"
          className="absolute right-0 top-full mt-2 z-50 w-64 rounded-lg border border-white/10 bg-[#0e1621]/95 backdrop-blur-md p-3 text-sm text-gray-200 shadow-lg"
          onClick={() => setHint(null)}
        >
          {error ?? hint}
        </div>
      )}
    </div>
  );
}
