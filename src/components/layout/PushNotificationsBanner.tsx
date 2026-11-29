'use client';

import { useState } from 'react';
import { Bell, LoaderCircle, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { usePushNotifications } from '@/hooks/usePushNotifications';

const DISMISSED_KEY = 'telegraf:push-prompt-dismissed';

interface PushNotificationsBannerProps {
  user: { id: string; name?: string | null; email?: string | null } | null;
}

/**
 * Одноразовий м'який банер після першого логіну: пропонує увімкнути
 * фонові пуш-сповіщення. Показується лише якщо_push підтримується,
 * користувач не підписаний, дозвіл ще не вирішено, і банер не закривали.
 */
export function PushNotificationsBanner({ user }: PushNotificationsBannerProps) {
  const { isSupported, permission, isSubscribed, isLoading, subscribe } =
    usePushNotifications();
  const [dismissed, setDismissed] = useState<boolean | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem(DISMISSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const show =
    isSupported &&
    !!user &&
    !isSubscribed &&
    permission === 'default' &&
    dismissed !== true;

  if (!show) return null;

  const handleSubscribe = async () => {
    const ok = await subscribe(); // user gesture — кнопка
    if (ok) {
      toast('Сповіщення увімкнено.');
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, 'true');
    } catch {
      /* ignore storage errors */
    }
  };

  return (
    <div
      className="fixed bottom-4 left-4 right-4 sm:bottom-6 sm:left-auto sm:right-6 sm:w-80 z-[1000] flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4 rounded-xl border border-white/10 bg-[#0e1621]/95 backdrop-blur-md p-4 sm:p-5 shadow-2xl"
    >
      <div className="flex items-center gap-3">
        <Bell className="h-5 w-5 text-blue-400" />
        <div className="text-sm sm:text-base">
          <p className="font-medium text-white">
            Отримуйте сповіщення про нові повідомлення
          </p>
          <p className="text-xs text-gray-400 mt-0.5">
            Після закриття вкладки ви будете отримувати сповіщення у шторці.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:flex-shrink-0">
        <Button
          type="button"
          size="sm"
          onClick={handleSubscribe}
          disabled={isLoading}
          className="px-3 py-2 text-sm"
        >
          {isLoading ? (
            <>
              <LoaderCircle className="w-4 h-4 shrink-0 mr-1 animate-spin" />
              Увімкнути…
            </>
          ) : (
            <>
              <Bell className="w-4 h-4 mr-1" />
              Увімкнути сповіщення
            </>
          )}
        </Button>
        <button
          type="button"
          onClick={handleDismiss}
          className="p-2 rounded-lg hover:bg-white/[0.05] text-gray-400 hover:text-white"
          aria-label="Закрити"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
