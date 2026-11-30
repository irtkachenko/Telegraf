'use client';

import { Smile } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

const EmojiPickerPanel = dynamic(() => import('./EmojiPickerPanel'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[380px] items-center justify-center text-sm text-gray-400">
      Завантаження…
    </div>
  ),
});

/** Кнопка зі смайлом і випадаючою панеллю емодзі; закривається по кліку поза нею та по Esc. */
export function EmojiPickerButton({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Емодзі"
        aria-expanded={open}
        title="Емодзі"
        className="mb-0.5 rounded-full p-3 text-gray-400 transition-all hover:bg-white/10 hover:text-white"
      >
        <Smile size={20} />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-50 mb-2 w-[min(92vw,22rem)] overflow-hidden rounded-2xl border border-white/10 bg-[#0e1621] shadow-2xl">
          <EmojiPickerPanel onPick={onPick} />
        </div>
      )}
    </div>
  );
}
