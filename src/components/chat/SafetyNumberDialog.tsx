'use client';

import { Copy, Share2, Shield, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useSafetyNumber } from '@/hooks/chat/useSafetyNumber';
import { cn } from '@/lib/utils';

interface Props {
  peerId: string;
  peerName: string;
  /** Викликається після свідомого прийняття нового ключа (щоб чат перерозшифровувався). */
  onTrust?: () => void;
}

function Groups({ value, className }: { value: string; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-4 gap-x-3 gap-y-2 rounded border border-white/10 bg-black/40 p-3 font-mono text-sm tracking-wider text-white select-all',
        className,
      )}
    >
      {value.split(' ').map((g, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: статичний список із 12 груп
        <span key={`${i}-${g}`}>{g}</span>
      ))}
    </div>
  );
}

export function SafetyNumberDialog({ peerId, peerName, onTrust }: Props) {
  const s = useSafetyNumber(peerId);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = async () => {
    if (!s.number) return;
    try {
      await navigator.clipboard.writeText(s.number);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // буфер обміну недоступний: номер можна виділити вручну
    }
  };
  const share = async () => {
    if (!s.number) return;
    try {
      await navigator.share({ text: `Номер безпеки Telegraf: ${s.number}` });
    } catch {
      // користувач скасував
    }
  };

  const Icon =
    s.status === 'verified'
      ? ShieldCheck
      : s.status === 'changed' || s.serverNumber
        ? ShieldAlert
        : Shield;
  const iconColor =
    s.status === 'verified'
      ? 'text-green-400'
      : s.status === 'changed' || s.serverNumber
        ? 'text-amber-400'
        : 'text-gray-400';

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Безпека чату: номер безпеки"
          title="Безпека чату"
          className="p-1.5 rounded hover:bg-white/10 transition-colors"
        >
          <Icon size={16} className={iconColor} />
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md bg-[#0b0b0f] text-white border-white/10">
        <DialogHeader>
          <DialogTitle>Безпека чату з {peerName}</DialogTitle>
          <DialogDescription className="text-gray-400">
            Номер безпеки однаковий у вас обох, якщо ніхто не підмінив ключі шифрування.
          </DialogDescription>
        </DialogHeader>

        {s.loading && <p className="text-sm text-gray-400">Завантаження…</p>}
        {s.error && (
          <p className="rounded border border-red-500/40 bg-red-900/30 p-2 text-xs text-red-300">
            {s.error}
          </p>
        )}

        {s.number && (
          <>
            <p
              className={cn(
                'text-sm font-medium',
                s.status === 'verified' && 'text-green-400',
                s.status === 'changed' && 'text-amber-400',
                s.status === 'unverified' && 'text-gray-300',
              )}
            >
              {s.status === 'verified' && '✓ Ключ перевірено'}
              {s.status === 'unverified' && 'Ключ ще не перевірено'}
              {s.status === 'changed' && '⚠️ Ключ змінився після перевірки'}
            </p>

            <Groups value={s.number} />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={copy}
                className="flex flex-1 items-center justify-center gap-2 rounded bg-white/10 px-3 py-2 text-sm hover:bg-white/15"
              >
                <Copy size={14} />
                {copied ? 'Скопійовано' : 'Скопіювати'}
              </button>
              {canShare && (
                <button
                  type="button"
                  onClick={share}
                  className="flex flex-1 items-center justify-center gap-2 rounded bg-white/10 px-3 py-2 text-sm hover:bg-white/15"
                >
                  <Share2 size={14} />
                  Поділитись
                </button>
              )}
            </div>

            <p className="text-xs text-amber-200/80">
              Порівняйте номер зі співрозмовником <b>не в цьому чаті</b>: по телефону, в іншому
              месенджері або вживу. Повідомлення в цьому чаті могла б підмінити та сама сторона, яку
              ви перевіряєте. Якщо номери збігаються, ключі справжні.
            </p>

            {s.serverNumber && (
              <div className="space-y-2 rounded border border-amber-500/40 bg-amber-900/20 p-3">
                <p className="text-sm font-semibold text-amber-300">
                  Сервер зараз віддає інший ключ співрозмовника
                </p>
                <p className="text-xs text-amber-200/80">
                  Це може бути перевстановлення застосунку, а може бути підміна. Спочатку звірте
                  номер нового ключа поза чатом:
                </p>
                <Groups value={s.serverNumber} />
                <button
                  type="button"
                  onClick={async () => {
                    await s.acceptServerKey();
                    onTrust?.();
                  }}
                  className="w-full rounded bg-amber-600 px-3 py-2 text-sm font-medium hover:bg-amber-500"
                >
                  Номери збіглись — прийняти новий ключ
                </button>
              </div>
            )}

            {s.status === 'verified' ? (
              <button
                type="button"
                onClick={s.unmarkVerified}
                className="rounded border border-white/15 px-3 py-2 text-sm text-gray-300 hover:bg-white/5"
              >
                Зняти позначку «перевірено»
              </button>
            ) : (
              <button
                type="button"
                onClick={s.markVerified}
                disabled={!!s.serverNumber}
                className="rounded bg-blue-600 px-3 py-2 text-sm font-medium hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Я звірив номер — позначити як перевірений
              </button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}