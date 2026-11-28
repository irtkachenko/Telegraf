'use client';

import { FileIcon } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { type AttachmentRef, decryptFile } from '@/lib/crypto/attachments';
import { createClient } from '@/lib/supabase/client';

interface Props {
  items: AttachmentRef[];
  onSettled?: () => void;
}

type Loaded = { ref: AttachmentRef; url: string } | { ref: AttachmentRef; error: true };

/**
 * Вкладення зашифрованого повідомлення: у bucket `attachments` лежить лише шифротекст,
 * ключ і iv приходять всередині розшифрованого повідомлення. Тягнемо через
 * авторизований клієнт Supabase, розшифровуємо в браузері й показуємо через blob: URL.
 */
function E2EEAttachments({ items, onSettled }: Props) {
  const [loaded, setLoaded] = useState<Loaded[]>([]);
  const signature = items.map((i) => i.path).join('|');

  // biome-ignore lint/correctness/useExhaustiveDependencies: перезапуск лише при зміні набору файлів
  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    (async () => {
      const supabase = createClient();
      const out: Loaded[] = [];
      for (const ref of items) {
        try {
          if (!supabase) throw new Error('no supabase client');
          const { data, error } = await supabase.storage.from('attachments').download(ref.path);
          if (error || !data) throw error ?? new Error('empty download');
          const blob = await decryptFile(await data.arrayBuffer(), ref);
          const url = URL.createObjectURL(blob);
          urls.push(url);
          out.push({ ref, url });
        } catch (e) {
          console.error('[E2EEAttachments] cannot load attachment', e);
          out.push({ ref, error: true });
        }
      }
      if (cancelled) {
        for (const u of urls) URL.revokeObjectURL(u);
        return;
      }
      setLoaded(out);
      onSettled?.();
    })();
    return () => {
      cancelled = true;
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, [signature]);

  if (items.length === 0) return null;

  return (
    <div className="mt-2 space-y-1.5 max-w-md w-full min-w-0">
      {items.map((ref) => {
        const l = loaded.find((x) => x.ref.path === ref.path);
        if (!l) {
          return (
            <div key={ref.path} className="text-xs text-white/40 p-2">
              🔒 Розшифровуємо вкладення…
            </div>
          );
        }
        if ('error' in l) {
          return (
            <div key={ref.path} className="text-xs text-red-300/80 p-2">
              ⚠️ Не вдалося розшифрувати вкладення
            </div>
          );
        }
        if (ref.mime.startsWith('image/')) {
          return (
            // biome-ignore lint/performance/noImgElement: blob: URL, next/image не підходить
            // biome-ignore lint/a11y/useAltText: ім'я файлу береться з payload
            <img
              key={ref.path}
              src={l.url}
              alt={ref.name ?? 'Зображення'}
              className="rounded-lg max-h-80 w-auto"
            />
          );
        }
        if (ref.mime.startsWith('video/')) {
          return (
            // biome-ignore lint/a11y/useMediaCaption: користувацьке відео без субтитрів
            <video key={ref.path} src={l.url} controls className="rounded-lg max-h-80 w-auto" />
          );
        }
        return (
          <a
            key={ref.path}
            href={l.url}
            download={ref.name ?? 'file'}
            className="flex items-center gap-2.5 p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] text-sm"
          >
            <FileIcon className="w-3.5 h-3.5 text-[#6b7ae0]" />
            <span className="truncate">{ref.name ?? 'Файл'}</span>
          </a>
        );
      })}
    </div>
  );
}

export default memo(E2EEAttachments);