'use client';

import { Mic, MicOff, Phone, PhoneOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CallEndReason } from '@/lib/calls/types';
import { useCall } from './CallProvider';

const NOTICE: Record<CallEndReason, string> = {
  hangup: 'Дзвінок завершено',
  rejected: 'Дзвінок відхилено',
  busy: 'Співрозмовник зайнятий',
  timeout: 'Немає відповіді',
  failed: 'Не вдалося з’єднатись',
  identity_changed: 'Ключ співрозмовника змінився: перевірте його в чаті',
  no_keys: 'Співрозмовник ще не має ключів шифрування',
  media_denied: 'Немає доступу до мікрофона',
  unavailable: 'Дзвінок недоступний',
};

function formatElapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Екран дзвінка: вхідний, вихідний, активний; а також звук співрозмовника. */
export function CallOverlay() {
  const call = useCall();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [now, setNow] = useState(() => Date.now());

  const remote = call?.remoteStream ?? null;
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.srcObject = remote;
    if (remote) void el.play().catch(() => {});
  }, [remote]);

  const connectedAt = call?.state.connectedAt ?? null;
  useEffect(() => {
    if (!connectedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [connectedAt]);

  const reason = call?.state.endedReason ?? null;
  const dismiss = call?.dismissNotice;
  useEffect(() => {
    if (!(reason && dismiss)) return;
    const t = setTimeout(dismiss, 4000);
    return () => clearTimeout(t);
  }, [reason, dismiss]);

  if (!call) return null;
  const { state } = call;
  const name = state.peerName ?? 'Співрозмовник';

  const status =
    state.phase === 'outgoing'
      ? 'Дзвінок…'
      : state.phase === 'incoming'
        ? 'Вхідний дзвінок'
        : state.phase === 'connecting'
          ? 'З’єднання…'
          : connectedAt
            ? formatElapsed(now - connectedAt)
            : '';

  return (
    <>
      <audio ref={audioRef} autoPlay playsInline>
        <track kind="captions" />
      </audio>

      {state.phase === 'idle' && reason && (
        <div
          role="status"
          className="fixed top-[calc(env(safe-area-inset-top)+4.25rem)] left-1/2 z-[1000] -translate-x-1/2 rounded-full border border-white/10 bg-black/90 px-4 py-2 text-sm text-white shadow-xl"
        >
          {NOTICE[reason]}
        </div>
      )}

      {state.phase !== 'idle' && (
        <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.25rem)] z-[1000] mx-auto w-[min(92vw,22rem)] rounded-2xl border border-white/10 bg-[#0b0b0f]/95 p-4 text-white shadow-2xl backdrop-blur">
          <p className="truncate text-base font-semibold">{name}</p>
          <p className="mb-3 text-sm text-gray-400">{status}</p>

          {state.phase === 'incoming' ? (
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => void call.reject()}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-red-600 py-2 text-sm font-medium hover:bg-red-500"
              >
                <PhoneOff size={16} /> Відхилити
              </button>
              <button
                type="button"
                onClick={() => void call.accept()}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-green-600 py-2 text-sm font-medium hover:bg-green-500"
              >
                <Phone size={16} /> Прийняти
              </button>
            </div>
          ) : (
            <div className="flex gap-3">
              {(state.phase === 'connecting' || state.phase === 'connected') && (
                <button
                  type="button"
                  onClick={call.toggleMute}
                  aria-label={call.mic === 'live' ? 'Вимкнути мікрофон' : 'Увімкнути мікрофон'}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-full py-2 text-sm hover:bg-white/15 ${
                    call.mic === 'live' ? 'bg-white/10' : 'bg-amber-600/30 text-amber-100'
                  }`}
                >
                  {call.mic === 'live' ? <Mic size={16} /> : <MicOff size={16} />}
                  {call.mic === 'live'
                    ? 'Мікрофон'
                    : call.mic === 'muted'
                      ? 'Без звуку'
                      : 'Увімкнути мікрофон'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void call.hangup()}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-red-600 py-2 text-sm font-medium hover:bg-red-500"
              >
                <PhoneOff size={16} /> {state.phase === 'outgoing' ? 'Скасувати' : 'Завершити'}
              </button>
            </div>
          )}

          {call.micIssue && state.phase !== 'incoming' && (
            <p className="mt-3 text-xs text-amber-200/80">
              {call.micIssue === 'denied'
                ? 'Мікрофон не дозволено. Ви чуєте співрозмовника; натисніть «Увімкнути мікрофон» і дозвольте доступ (або змініть його в налаштуваннях сайту).'
                : 'Мікрофон не знайдено. Ви чуєте співрозмовника.'}
            </p>
          )}

          {state.phase === 'connected' && (
            <p className="mt-3 text-xs text-amber-200/80">
              Щоб переконатись, що розмова захищена, звірте номер безпеки голосом (щит у шапці
              чату).
            </p>
          )}
        </div>
      )}
    </>
  );
}
