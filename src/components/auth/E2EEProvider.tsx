'use client';

import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { initE2EE } from '@/lib/crypto/init';
import type { CryptoCtx } from '@/lib/crypto/messages';
import { createClient } from '@/lib/supabase/client';

export const E2EE_ENABLED = process.env.NEXT_PUBLIC_E2EE === '1';

const CryptoContext = createContext<CryptoCtx | null>(null);
export const useCryptoCtx = (): CryptoCtx | null => useContext(CryptoContext);

interface E2EEProviderProps {
  userId: string;
  children: ReactNode;
}

export function E2EEProvider({ userId, children }: E2EEProviderProps) {
  const [ctx, setCtx] = useState<CryptoCtx | null>(null);
  const [identityReset, setIdentityReset] = useState(false);
  const [error, setError] = useErrorState();

  useEffect(() => {
    if (!E2EE_ENABLED || !userId) return;
    let alive = true;
    initE2EE(createClient(), userId)
      .then((result) => {
        if (!alive) return;
        setCtx(result.ctx);
        setIdentityReset(result.identityReset);
        // Просимо браузер не витісняти IndexedDB з ключами й історією при нестачі місця.
        void navigator.storage?.persist?.().catch(() => false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err);
      });
    return () => {
      alive = false;
    };
  }, [userId, setError]);

  return (
    <CryptoContext.Provider value={ctx}>
      {identityReset && <IdentityResetBanner />}
      {error && <InitErrorBanner error={error} />}
      {ctx && <DeviceHistoryNotice />}
      {children}
    </CryptoContext.Provider>
  );
}

function useErrorState() {
  const [err, setErr] = useState<Error | null>(null);
  return [err, setErr] as [Error | null, (e: Error) => void];
}

function IdentityResetBanner() {
  return (
    <div className="p-3 mb-4 rounded border border-amber-500 bg-amber-900/20 text-amber-200 text-sm">
      Ключі шифрування створено заново. Стара історія недоступна, а співрозмовники побачать зміну
      ключа безпеки.
    </div>
  );
}

function InitErrorBanner({ error }: { error: Error }) {
  return (
    <div className="p-3 mb-4 rounded border border-red-500 bg-red-900/20 text-red-200 text-sm">
      Помилка ініціалізації шифрування: {error.message}
    </div>
  );
}

const NOTICE_KEY = 'telegraf:device-history-notice:v1';

/**
 * Одноразове попередження: ключі й розшифрована історія живуть лише в цьому браузері.
 * Сервер бачить тільки шифротекст і відновити історію не може (це свідомий вибір безпеки).
 */
function DeviceHistoryNotice() {
  const [visible, setVisible] = useState(() => {
    try {
      return localStorage.getItem(NOTICE_KEY) !== '1';
    } catch {
      return false;
    }
  });
  if (!visible) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(NOTICE_KEY, '1');
    } catch {
      // приватний режим: просто ховаємо до перезавантаження
    }
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-labelledby="device-history-title"
      className="fixed inset-x-3 bottom-3 z-[950] mx-auto max-w-md rounded-2xl border border-white/10 bg-[#121316]/95 p-4 text-sm text-gray-300 shadow-2xl backdrop-blur-xl sm:bottom-6"
    >
      <p id="device-history-title" className="mb-1.5 font-semibold text-white">
        🔒 Історія зберігається лише на цьому пристрої
      </p>
      <p className="leading-relaxed text-gray-400">
        Повідомлення шифруються наскрізно: сервер бачить лише шифротекст. Ключі та розшифрована
        історія лежать тільки в цьому браузері. Якщо очистити дані сайту, перевстановити браузер або
        увійти з іншого пристрою, старі повідомлення там прочитати не вийде, і відновити їх неможливо.
      </p>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={dismiss}
          className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500"
        >
          Зрозуміло
        </button>
      </div>
    </div>
  );
}
