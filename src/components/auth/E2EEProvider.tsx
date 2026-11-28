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
