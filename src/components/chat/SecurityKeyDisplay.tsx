'use client';

import { AlertCircle, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCryptoCtx } from '@/components/auth/E2EEProvider';
import { b64ToAb } from '@/lib/crypto/encoding';
import { safetyNumber } from '@/lib/crypto/safety-number';
import { supabase } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface SecurityKeyDisplayProps {
  peerId: string;
  peerName: string;
  onTrust?: () => void;
  className?: string;
}

export function SecurityKeyDisplay({
  peerId,
  peerName,
  onTrust,
  className,
}: SecurityKeyDisplayProps) {
  const ctx = useCryptoCtx();
  const [safety, setSafety] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [trusted, setTrusted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ctx || !peerId) return;
    let cancelled = false;
    (async () => {
      try {
        // Перевіряємо, чи вже довіряємо цьому ключу
        const known = await ctx.store.getRemoteIdentity(peerId);
        setTrusted(!!known);

        // Отримуємо поточний ключ співрозмовника з сервера
        const { data, error: err } = await supabase
          .from('e2ee_identity')
          .select('identity_key')
          .eq('user_id', peerId)
          .single();
        if (err || !data) {
          setError('Не вдалося отримати ключ співрозмовника');
          return;
        }

        // Отримуємо свій ключ
        const myPair = await ctx.store.getIdentityKeyPair();
        if (!myPair) {
          setError('Ваш ключ не ініціалізовано');
          return;
        }

        const num = await safetyNumber(
          ctx.userId,
          myPair.pubKey as ArrayBuffer,
          peerId,
          b64ToAb(data.identity_key),
        );
        if (!cancelled) setSafety(num);
      } catch {
        if (!cancelled) setError('Помилка завантаження ключа безпеки');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ctx, peerId]);

  const handleTrust = async () => {
    if (!ctx || !safety) return;
    setLoading(true);
    try {
      const { data } = await supabase
        .from('e2ee_identity')
        .select('identity_key')
        .eq('user_id', peerId)
        .single();
      if (!data) throw new Error('Ключ не знайдено');

      await ctx.store.trustNewIdentity(peerId, b64ToAb(data.identity_key));
      setTrusted(true);
      onTrust?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка довіри');
    } finally {
      setLoading(false);
    }
  };

  if (trusted) {
    return (
      <div
        className={cn(
          'flex items-center gap-2 p-3 rounded bg-green-900/20 border border-green-500/30 text-green-400 text-sm',
          className,
        )}
      >
        <ShieldCheck size={16} />
        <span>Ключ безпеки підтверджено</span>
      </div>
    );
  }

  return (
    <div className={cn('p-4 rounded bg-amber-900/30 border border-amber-500/40', className)}>
      <div className="flex items-start gap-3 mb-3">
        <AlertCircle size={20} className="text-amber-400 shrink-0" />
        <div>
          <h3 className="text-sm font-semibold text-white">Ключ безпеки не підтверджено</h3>
          <p className="text-xs text-amber-200/70 mt-1">
            Повідомлення від {peerName} зашифровані, але ключ безпеки не перевірено.
          </p>
        </div>
      </div>

      {safety && (
        <div className="mb-4">
          <p className="text-xs text-amber-200/70 mb-2">
            Номер безпеки (перевірте через інший месенджер):
          </p>
          <div className="flex items-center gap-2 bg-black/40 p-3 rounded border border-white/10">
            <span className="text-xs font-mono text-amber-300 select-all truncate">{safety}</span>
          </div>
          <p className="text-xs text-amber-200/60 mt-2">
            Порівняйте цей номер з номером у співрозмовника через інший месенджер (Telegram, телефон
            і т.д.).
          </p>
        </div>
      )}

      {error && (
        <div className="mb-3 p-2 rounded bg-red-900/30 border border-red-500/40 text-red-300 text-xs">
          {error}
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleTrust}
          disabled={loading || !safety || trusted}
          className={cn(
            'flex-1 px-3 py-2 rounded text-sm font-medium transition-colors',
            loading || !safety || trusted
              ? 'bg-amber-900/50 text-amber-300 cursor-not-allowed'
              : 'bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50',
          )}
        >
          {loading ? 'Перевіряємо...' : 'Я перевірив номер — довірити ключ'}
        </button>
      </div>
    </div>
  );
}
