import { describe, expect, it, vi } from 'vitest';

vi.mock('../attachments', () => ({
  decryptFile: vi.fn(async (buf: ArrayBuffer) => new Blob([buf])),
}));

import { getCachedAttachmentUrl, loadAttachment, seedAttachment } from '../attachment-cache';

const ref = (path: string) => ({ path, key: 'k', iv: 'iv', mime: 'image/png' });

describe('attachment-cache', () => {
  it('качає й розшифровує файл один раз, навіть при паралельних запитах', async () => {
    const download = vi.fn(async () => new ArrayBuffer(4));
    const [a, b] = await Promise.all([
      loadAttachment(ref('c/u/1'), download),
      loadAttachment(ref('c/u/1'), download),
    ]);
    expect(a).toBe(b);
    expect(await loadAttachment(ref('c/u/1'), download)).toBe(a);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('засіяний файл відправника не качається', async () => {
    seedAttachment('c/u/2', new Blob(['x']));
    const download = vi.fn();
    expect(await loadAttachment(ref('c/u/2'), download)).toBe(getCachedAttachmentUrl('c/u/2'));
    expect(download).not.toHaveBeenCalled();
  });
});
