'use client';

import { Reply } from 'lucide-react';
import { type ReactNode, useRef } from 'react';

const TRIGGER = 56;

/** Свайп вліво по повідомленню = «Відповісти» (як у Telegram). Лише дотик; на ПК не діє. */
export default function SwipeToReply({
  children,
  onTrigger,
  disabled,
}: {
  children: ReactNode;
  onTrigger: () => void;
  disabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const icon = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; locked: boolean | null } | null>(null);
  const dx = useRef(0);

  const apply = (x: number) => {
    dx.current = x;
    if (box.current) box.current.style.transform = x ? `translateX(${x}px)` : '';
    if (icon.current) icon.current.style.opacity = String(Math.min(1, Math.abs(x) / TRIGGER));
  };

  if (disabled) return <>{children}</>;

  return (
    <div className="relative" style={{ touchAction: 'pan-y' }}>
      <div
        ref={icon}
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-1.5 text-white opacity-0"
      >
        <Reply className="h-4 w-4" />
      </div>
      <div
        ref={box}
        onTouchStart={(e) => {
          const t = e.touches[0];
          start.current = { x: t.clientX, y: t.clientY, locked: null };
        }}
        onTouchMove={(e) => {
          const s = start.current;
          if (!s) return;
          const t = e.touches[0];
          const mx = t.clientX - s.x;
          const my = t.clientY - s.y;
          if (s.locked === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
            s.locked = Math.abs(mx) > Math.abs(my) * 1.5 && mx < 0;
          }
          if (s.locked) apply(Math.max(-90, Math.min(0, mx)));
        }}
        onTouchEnd={() => {
          const fire = dx.current <= -TRIGGER;
          start.current = null;
          apply(0);
          if (fire) {
            navigator.vibrate?.(10);
            onTrigger();
          }
        }}
        onTouchCancel={() => {
          start.current = null;
          apply(0);
        }}
        style={{ transition: 'transform 0.15s ease-out' }}
      >
        {children}
      </div>
    </div>
  );
}
