'use client';

import { Download, FileIcon, ImageOff, LoaderCircle, Lock } from 'lucide-react';
import { lazy, memo, Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getCachedAttachmentUrl, loadAttachment } from '@/lib/crypto/attachment-cache';
import type { AttachmentRef } from '@/lib/crypto/attachments';
import { createClient } from '@/lib/supabase/client';
import type { Attachment } from '@/types';

const ImageModal = lazy(() => import('./ImageModal'));

interface Props {
  items: AttachmentRef[];
  onSettled?: () => void;
}

async function download(path: string): Promise<ArrayBuffer> {
  const supabase = createClient();
  if (!supabase) throw new Error('no supabase client');
  const { data, error } = await supabase.storage.from('attachments').download(path);
  if (error || !data) throw error ?? new Error('empty download');
  return data.arrayBuffer();
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

const MAX_MEDIA_W = 320;
const MAX_MEDIA_H = 320;

/** Вписує зображення в рамку 320×320, зберігаючи пропорції. */
function fitBox(w: number, h: number) {
  const k = Math.min(MAX_MEDIA_W / w, MAX_MEDIA_H / h, 1);
  return { width: Math.round(w * k), height: Math.round(h * k), maxWidth: '100%' };
}

const isMedia = (r: AttachmentRef) => r.mime.startsWith('image/') || r.mime.startsWith('video/');

/** Розшифрований blob: URL вкладення; null — ще вантажиться; 'error' — не вдалося. */
function useDecrypted(ref: AttachmentRef, enabled: boolean, onDone?: () => void) {
  const [url, setUrl] = useState<string | null | 'error'>(() => getCachedAttachmentUrl(ref.path) ?? null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: перезапуск лише при зміні файлу
  useEffect(() => {
    if (!enabled || url) return;
    let cancelled = false;
    loadAttachment(ref, download)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => !cancelled && setUrl('error'))
      .finally(() => !cancelled && onDone?.());
    return () => {
      cancelled = true;
    };
  }, [ref.path, enabled]);
  return url;
}

function MediaItem({
  att,
  onOpen,
  onSettled,
}: {
  att: AttachmentRef;
  onOpen: (url: string) => void;
  onSettled?: () => void;
}) {
  const url = useDecrypted(att, true, onSettled);
  const isVideo = att.mime.startsWith('video/');

  // Відомі розміри: резервуємо точне місце, тож завантаження не зсуває чат (без «стрибків»).
  const box = att.w && att.h ? fitBox(att.w, att.h) : null;

  if (url === null) {
    return (
      <div
        className="flex items-center justify-center gap-2 rounded-lg bg-white/[0.04] text-xs text-white/40"
        style={box ?? { height: 192, width: 256, maxWidth: '100%' }}
      >
        <LoaderCircle className="h-4 w-4 animate-spin" />
        <Lock className="h-3 w-3" />
      </div>
    );
  }
  if (url === 'error') {
    return (
      <div className="flex h-24 w-64 max-w-full items-center justify-center gap-2 rounded-lg bg-red-500/5 text-xs text-red-300/80">
        <ImageOff className="h-4 w-4" /> Не вдалося завантажити
      </div>
    );
  }
  if (isVideo) {
    return (
      // biome-ignore lint/a11y/useMediaCaption: користувацьке відео без субтитрів
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        className="max-h-80 w-auto rounded-lg"
        style={box ?? undefined}
      />
    );
  }
  return (
    <button type="button" onClick={() => onOpen(url)} className="block cursor-zoom-in">
      {/* biome-ignore lint/performance/noImgElement: blob: URL, next/image не підходить */}
      <img
        src={url}
        alt={att.name ?? 'Зображення'}
        className="max-h-80 w-auto rounded-lg object-cover"
        style={box ?? undefined}
        width={att.w}
        height={att.h}
        draggable={false}
      />
    </button>
  );
}

/** Файли (не медіа) качаємо лише за кліком, як у Telegram: не витрачаємо трафік наперед. */
function FileItem({ att }: { att: AttachmentRef }) {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const url = await loadAttachment(att, download);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.name ?? 'file';
      a.click();
    } catch {
      toast.error('Не вдалося завантажити файл');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={save}
      disabled={busy}
      className="group flex w-full min-w-0 items-center gap-2.5 rounded-lg bg-white/[0.03] p-2 text-left transition-colors hover:bg-white/[0.06]"
    >
      <span className="shrink-0 rounded bg-[#5e6ad2]/10 p-1.5">
        {busy ? (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#6b7ae0]" />
        ) : (
          <FileIcon className="h-3.5 w-3.5 text-[#6b7ae0]" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-gray-300 group-hover:text-white">
          {att.name ?? 'Файл'}
        </span>
        <span className="mt-0.5 block text-[10px] text-gray-600">{formatSize(att.size)}</span>
      </span>
      <Download className="h-3.5 w-3.5 shrink-0 text-gray-600 group-hover:text-gray-300" />
    </button>
  );
}

/**
 * Вкладення зашифрованого повідомлення: у bucket лежить лише шифротекст, ключ і iv приходять
 * у розшифрованому повідомленні. Розшифровані файли кешуються на сесію (attachment-cache).
 */
function E2EEAttachments({ items, onSettled }: Props) {
  const [viewer, setViewer] = useState<{ index: number; images: Attachment[] } | null>(null);
  if (items.length === 0) return null;

  const media = items.filter(isMedia);
  const files = items.filter((r) => !isMedia(r));

  const openImage = (path: string) => {
    const images = media
      .filter((r) => r.mime.startsWith('image/'))
      .map((r) => ({ ref: r, url: getCachedAttachmentUrl(r.path) }))
      .filter((x): x is { ref: AttachmentRef; url: string } => !!x.url);
    const index = Math.max(0, images.findIndex((x) => x.ref.path === path));
    setViewer({
      index,
      images: images.map(
        (x) =>
          ({
            id: x.ref.path,
            type: 'image',
            url: x.url,
            metadata: { name: x.ref.name ?? 'image', size: x.ref.size },
          }) as Attachment,
      ),
    });
  };

  return (
    <div className="mt-2 w-full min-w-0 max-w-md space-y-1.5">
      {media.length > 0 && (
        <div className={media.length > 1 ? 'grid grid-cols-2 gap-1' : ''}>
          {media.map((r) => (
            <MediaItem key={r.path} att={r} onOpen={() => openImage(r.path)} onSettled={onSettled} />
          ))}
        </div>
      )}
      {files.map((r) => (
        <FileItem key={r.path} att={r} />
      ))}
      {viewer && (
        <Suspense fallback={null}>
          <ImageModal
            isOpen
            images={viewer.images}
            initialIndex={viewer.index}
            onClose={() => setViewer(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

export default memo(E2EEAttachments);
