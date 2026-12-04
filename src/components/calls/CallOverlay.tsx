'use client';

import { Info, Lock, Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import Image from 'next/image';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { CallDiagnostics } from '@/lib/calls/peer';
import type { CallEndReason } from '@/lib/calls/types';
import { isNativeApp } from '@/lib/native/platform';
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

/** Кругла кнопка з підписом (у стилі Telegram). */
function RoundButton({
  label,
  onClick,
  tone,
  children,
}: {
  label: string;
  onClick: () => void;
  tone: 'glass' | 'light' | 'red' | 'green';
  children: ReactNode;
}) {
  const tones = {
    glass: 'bg-white/15 text-white hover:bg-white/25',
    light: 'bg-white text-[#0e1621] hover:bg-white/90',
    red: 'bg-[#e53935] text-white hover:bg-[#f44336]',
    green: 'bg-[#2ecc71] text-white hover:bg-[#3ddc84]',
  } as const;
  return (
    <div className="flex w-24 flex-col items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={`flex h-16 w-16 items-center justify-center rounded-full shadow-lg transition-colors active:scale-95 ${tones[tone]}`}
      >
        {children}
      </button>
      <span className="text-center text-xs leading-tight text-white/80">{label}</span>
    </div>
  );
}

function Avatar({ name, image, pulse }: { name: string; image: string | null; pulse: boolean }) {
  return (
    <div className="relative flex h-32 w-32 items-center justify-center">
      {pulse && (
        <>
          <span className="absolute inset-0 animate-ping rounded-full bg-white/10" />
          <span className="absolute -inset-3 rounded-full bg-white/5" />
        </>
      )}
      <div className="relative h-32 w-32 overflow-hidden rounded-full bg-gradient-to-br from-[#5b9bd5] to-[#2b5278] shadow-2xl ring-4 ring-white/10">
        {image ? (
          <Image src={image} alt={name} fill sizes="128px" className="object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-5xl font-semibold text-white">
            {name.trim().charAt(0).toUpperCase() || '?'}
          </span>
        )}
      </div>
    </div>
  );
}

function DiagnosticsPanel() {
  const call = useCall();
  const [d, setD] = useState<CallDiagnostics | null>(null);
  const getDiagnostics = call?.getDiagnostics;

  useEffect(() => {
    if (!getDiagnostics) return;
    let alive = true;
    const tick = async () => {
      const next = await getDiagnostics();
      if (alive) setD(next);
    };
    void tick();
    const t = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [getDiagnostics]);

  if (!d) return <p className="font-mono text-[11px] text-white/60">Немає даних</p>;
  return (
    <div className="space-y-0.5 font-mono text-[11px] leading-snug text-white/70">
      <p>
        з’єднання: {d.connection} / ICE: {d.ice}
      </p>
      <p>
        кандидати: host {d.gathered.host}, stun {d.gathered.srflx}, turn {d.gathered.relay}
      </p>
      <p>шлях: {d.pair ?? 'ще не обрано'}</p>
      <p>
        звук: прийнято {Math.round(d.bytesIn / 1024)} КБ, надіслано {Math.round(d.bytesOut / 1024)}{' '}
        КБ
      </p>
    </div>
  );
}

/** Екран дзвінка в стилі Telegram + елемент, що відтворює звук співрозмовника. */
export function CallOverlay() {
  const call = useCall();
  const audioRef = useRef<HTMLAudioElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [showTech, setShowTech] = useState(false);

  const remote = call?.remoteStream ?? null;
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.srcObject = remote;
    if (remote) void el.play().catch(() => {});
  }, [remote]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el) return;
    el.srcObject = remote;
    if (remote) void el.play().catch(() => {});
  }, [remote]);
  const localVideo = call?.localVideo ?? null;
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    el.srcObject = localVideo;
    if (localVideo) void el.play().catch(() => {});
  }, [localVideo]);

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
  const active = state.phase !== 'idle';
  const incoming = state.phase === 'incoming';
  // Мікрофон береться одразу при старті, тож кнопка потрібна вже під час виклику.
  const canMic =
    state.phase === 'outgoing' || state.phase === 'connecting' || state.phase === 'connected';
  const isVideo = state.media.video;

  const status =
    state.phase === 'outgoing'
      ? 'Дзвінок…'
      : incoming
        ? isVideo
          ? 'Вхідний відеодзвінок'
          : 'Вхідний аудіодзвінок'
        : state.phase === 'connecting'
          ? 'З’єднання…'
          : connectedAt
            ? formatElapsed(now - connectedAt)
            : '';

  const micLabel =
    call.mic === 'live' ? 'Мікрофон' : call.mic === 'muted' ? 'Без звуку' : 'Увімкнути мікрофон';

  const native = isNativeApp();
  const micHint =
    call.micIssue === 'denied' && native
      ? `Додаток не має дозволу на мікрофон${call.micError ? ` (${call.micError})` : ''}. Ви чуєте співрозмовника. Якщо системне вікно дозволу не зʼявляється, Android його вже не показує: відкрийте Налаштування телефона → Додатки → Telegraf → Дозволи → Мікрофон → Дозволити (так само «Камера» для відео). Потім поверніться в дзвінок і натисніть «Увімкнути мікрофон».`
      : call.micIssue === 'denied'
        ? call.micPerm === 'denied'
          ? `Браузер заблокував мікрофон для цього сайту й більше не питатиме${call.micError ? ` (${call.micError})` : ''}. Ви чуєте співрозмовника. Дозвіл змінюється лише вручну: Chrome → ⋮ → Налаштування → Налаштування сайтів → Мікрофон → знайдіть цей сайт → Дозволити. Потім поверніться в дзвінок і натисніть «Увімкнути мікрофон».`
          : `Мікрофон ще не дозволено${call.micError ? ` (${call.micError})` : ''}. Ви чуєте співрозмовника. Натисніть «Увімкнути мікрофон» і виберіть у вікні браузера «Дозволити» (не «Лише цього разу»).`
        : call.micIssue === 'none'
          ? 'Мікрофон не знайдено. Ви чуєте співрозмовника.'
          : null;

  return (
    <>
      <audio ref={audioRef} autoPlay playsInline>
        <track kind="captions" />
      </audio>

      {!active && reason && (
        <div
          role="status"
          className="fixed top-[calc(env(safe-area-inset-top)+4.25rem)] left-1/2 z-[1000] -translate-x-1/2 rounded-full border border-white/10 bg-black/90 px-4 py-2 text-sm text-white shadow-xl"
        >
          {NOTICE[reason]}
        </div>
      )}

      {active && (
        <div
          role="dialog"
          aria-label="Дзвінок"
          className="fixed inset-0 z-[1000] flex flex-col bg-gradient-to-b from-[#2b5278] via-[#1c3a5e] to-[#0e1621] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-white sm:inset-auto sm:top-[calc(env(safe-area-inset-top)+4.5rem)] sm:right-4 sm:h-[32rem] sm:w-[22rem] sm:rounded-3xl sm:border sm:border-white/10 sm:shadow-2xl sm:pt-0 sm:pb-0 sm:overflow-hidden"
        >
          {isVideo && (
            // biome-ignore lint/a11y/useMediaCaption: потік дзвінка без субтитрів
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 -z-0 h-full w-full bg-black object-cover"
            />
          )}
          {isVideo && localVideo && (
            // biome-ignore lint/a11y/useMediaCaption: власне превʼю
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="absolute right-3 top-14 z-10 h-32 w-24 rounded-xl border border-white/20 bg-black object-cover shadow-xl [transform:scaleX(-1)]"
            />
          )}
          <div className="relative z-10 flex items-center justify-between px-4 pt-4">
            <span className="flex items-center gap-1.5 text-xs text-white/70">
              <Lock size={12} /> Наскрізне шифрування
            </span>
            <button
              type="button"
              onClick={() => setShowTech((v) => !v)}
              aria-label="Технічна інформація"
              className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
            >
              <Info size={16} />
            </button>
          </div>

          <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-4 px-6">
            <Avatar
              name={name}
              image={call.peerImage}
              pulse={state.phase === 'outgoing' || incoming}
            />
            <div className="text-center">
              <p className="max-w-[16rem] truncate text-2xl font-semibold">{name}</p>
              <p className="mt-1 text-sm text-white/70">{status}</p>
            </div>
            {showTech && (
              <div className="w-full rounded-xl bg-black/30 p-3">
                <DiagnosticsPanel />
              </div>
            )}
            {micHint && !incoming && (
              <p className="max-w-[18rem] text-center text-xs text-amber-200/90">{micHint}</p>
            )}
          </div>

          <div className="relative z-10 px-4 pb-6">
            {incoming ? (
              <div className="flex items-start justify-center gap-10">
                <RoundButton label="Відхилити" tone="red" onClick={() => void call.reject()}>
                  <PhoneOff size={28} />
                </RoundButton>
                <RoundButton label="Прийняти" tone="green" onClick={() => void call.accept()}>
                  <Phone size={28} />
                </RoundButton>
              </div>
            ) : (
              <div className="flex items-start justify-center gap-6">
                {canMic && isVideo && (
                  <RoundButton
                    label={
                      call.cam === 'live'
                        ? 'Камера'
                        : call.cam === 'off'
                          ? 'Без відео'
                          : 'Камери немає'
                    }
                    tone={call.cam === 'live' ? 'glass' : 'light'}
                    onClick={call.toggleCamera}
                  >
                    {call.cam === 'live' ? <Video size={28} /> : <VideoOff size={28} />}
                  </RoundButton>
                )}
                {canMic && (
                  <RoundButton
                    label={micLabel}
                    tone={call.mic === 'live' ? 'glass' : 'light'}
                    onClick={call.toggleMute}
                  >
                    {call.mic === 'live' ? <Mic size={28} /> : <MicOff size={28} />}
                  </RoundButton>
                )}
                <RoundButton
                  label={state.phase === 'outgoing' ? 'Скасувати' : 'Завершити'}
                  tone="red"
                  onClick={() => void call.hangup()}
                >
                  <PhoneOff size={28} />
                </RoundButton>
              </div>
            )}
            {state.phase === 'connected' && (
              <p className="mt-4 text-center text-[11px] text-white/50">
                Щоб переконатись, що розмова захищена, звірте номер безпеки голосом (щит у шапці
                чату).
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
