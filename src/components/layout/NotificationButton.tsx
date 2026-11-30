'use client';

import { Bell, BellOff, BellRing, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { isIOS, isStandalone } from '@/lib/push';

/**
 * Дзвіночок у навбарі. Стан береться з usePushNotifications().status, який рахується
 * з трьох місць: дозвіл браузера, підписка в браузері, підписка на сервері.
 * Кожен тап спочатку звіряє всі три (це робить enablePush/disablePush).
 */
export function NotificationButton() {
  const { status, isLoading, error, subscribe, unsubscribe } = usePushNotifications();
  const [hint, setHint] = useState<string | null>(null);

  const iosNeedsInstall = isIOS() && !isStandalone();

  if (status === 'unsupported' && !iosNeedsInstall) return null;

  const handleClick = async () => {
    setHint(null);

    if (iosNeedsInstall) {
      setHint(
        'Додайте застосунок на початковий екран: Поділитися → «На початковий екран», і відкрийте його звідти.',
      );
      return;
    }
    if (status === 'blocked') {
      setHint(
        'Сповіщення заблоковані. Дозвольте їх у налаштуваннях сайту/застосунку (значок замка біля адреси або Налаштування телефона → Застосунки → Сповіщення), потім поверніться сюди.',
      );
      return;
    }
    if (status === 'on') {
      if (await unsubscribe()) toast('Сповіщення вимкнено.');
      return;
    }
    // off або out_of_sync (підписка в браузері є, а на сервері немає): спробуємо (від)новити.
    if (await subscribe()) toast('Сповіщення увімкнено.');
  };

  const Icon = status === 'blocked' ? BellOff : status === 'on' ? BellRing : Bell;
  const attention = !isLoading && (status === 'off' || status === 'out_of_sync');
  const label = status === 'on' ? 'Вимкнути сповіщення' : 'Увімкнути сповіщення';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleClick}
        disabled={isLoading}
        aria-label={label}
        title={
          status === 'out_of_sync'
            ? 'Сповіщення не синхронізовані: натисніть, щоб відновити'
            : label
        }
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-transparent transition-colors hover:border-white/10 hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-50"
      >
        {isLoading ? (
          <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-white" />
        ) : (
          <Icon className="h-5 w-5 text-white" />
        )}
        {attention && (
          <span
            className={`absolute top-1 right-1 h-2.5 w-2.5 rounded-full border-2 border-[#0e1621] ${
              status === 'out_of_sync' ? 'bg-amber-400' : 'bg-red-500'
            }`}
          />
        )}
      </button>

      {(hint || error) && (
        <button
          type="button"
          aria-live="polite"
          className="absolute top-full right-0 z-50 mt-2 w-64 rounded-lg border border-white/10 bg-[#0e1621]/95 p-3 text-left text-sm text-gray-200 shadow-lg backdrop-blur-md"
          onClick={() => setHint(null)}
        >
          {error ?? hint}
        </button>
      )}
    </div>
  );
}
