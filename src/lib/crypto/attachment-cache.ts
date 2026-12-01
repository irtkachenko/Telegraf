import { LRUCache } from 'lru-cache';
import { type AttachmentRef, decryptFile } from './attachments';

/**
 * Кеш розшифрованих вкладень (blob: URL) на час сесії.
 *
 * Virtuoso розмонтовує бульбашки поза екраном, тож без кешу кожне прокручування чату
 * знову завантажувало й розшифровувало ті самі файли (трафік, CPU, батарея).
 * Ключ — шлях у бакеті: шлях унікальний, а вміст за ним незмінний.
 */
const sizes = new Map<string, number>();
const cache = new LRUCache<string, string>({
  max: 300,
  // Обмеження за обсягом, щоб великі відео не тримали пам'ять.
  maxSize: 400 * 1024 * 1024,
  sizeCalculation: (_url, path) => sizes.get(path) ?? 1,
  dispose: (url, path) => {
    URL.revokeObjectURL(url);
    sizes.delete(path);
  },
});
const inflight = new Map<string, Promise<string>>();

type Downloader = (path: string) => Promise<ArrayBuffer>;

export function getCachedAttachmentUrl(path: string): string | undefined {
  return cache.get(path);
}

/** Відправник уже має оригінал: кладемо його в кеш, щоб не качати власний файл назад. */
export function seedAttachment(path: string, blob: Blob) {
  if (cache.has(path)) return;
  sizes.set(path, Math.max(1, blob.size));
  cache.set(path, URL.createObjectURL(blob));
}

/** Завантажує й розшифровує вкладення один раз; паралельні виклики чекають той самий запит. */
export function loadAttachment(
  ref: Pick<AttachmentRef, 'path' | 'key' | 'iv' | 'mime'>,
  download: Downloader,
): Promise<string> {
  const hit = cache.get(ref.path);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(ref.path);
  if (!p) {
    p = (async () => {
      const blob = await decryptFile(await download(ref.path), ref);
      seedAttachment(ref.path, blob);
      return cache.get(ref.path) ?? URL.createObjectURL(blob);
    })().finally(() => inflight.delete(ref.path));
    inflight.set(ref.path, p);
  }
  return p;
}
