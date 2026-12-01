import type { AttachmentRef } from './attachments';
import type { ForwardInfo, ReplyQuote } from './messages';
import {
  type CryptoCtx,
  type E2EEState,
  type MessageRow,
  decryptRow,
  toUiMessage,
} from './messages';

/** Рядок повідомлення для UI: розшифрований content + стан + вкладення з payload. */
export type UiRow<R> = R & {
  e2ee_state: E2EEState;
  e2eeAttachments: AttachmentRef[];
  e2eeReply?: ReplyQuote | null;
  e2eeForward?: ForwardInfo | null;
};

interface Entry<R> {
  sig: string;
  row: UiRow<R>;
}
export type DecryptCache<R> = Map<string, Entry<R>>;

type Row = MessageRow & { created_at: string; updated_at?: string | null };

const sigOf = (r: Row) => `${r.ciphertext ?? ''}|${r.content ?? ''}|${r.updated_at ?? ''}`;

// Payload приходить від співрозмовника: перевіряємо форму, перш ніж показувати.
function safeReply(r: unknown): ReplyQuote | null {
  if (!r || typeof r !== 'object') return null;
  const { id, text, sid } = r as Record<string, unknown>;
  if (typeof id !== 'string' || typeof text !== 'string') return null;
  return { id, text: text.slice(0, 200), sid: typeof sid === 'string' ? sid : null };
}

function safeForward(f: unknown): ForwardInfo | null {
  if (!f || typeof f !== 'object') return null;
  const { name } = f as Record<string, unknown>;
  return typeof name === 'string' && name ? { name: name.slice(0, 64) } : null;
}

/** identity_changed не кешуємо як остаточний: після «Довіряти» його треба спробувати знову. */
const isFinal = (s: E2EEState) => s !== 'identity_changed';

/** Забути результати, що не є успішними (викликається з retry()). */
export function resetUnsuccessful<R>(cache: DecryptCache<R>) {
  for (const [id, e] of cache) {
    if (e.row.e2ee_state !== 'ok' && e.row.e2ee_state !== 'plain') cache.delete(id);
  }
}

/**
 * Розшифровує лише нові/змінені рядки, ПОСЛІДОВНО за created_at (порядок для ratchet),
 * а повертає їх у вихідному порядку списку. Готові результати беруться з кешу в пам'яті,
 * тож IndexedDB не читається для всього чату на кожну подію.
 */
export async function decryptChatRows<R extends Row>(
  ctx: CryptoCtx,
  rows: R[],
  cache: DecryptCache<R>,
  isCancelled: () => boolean = () => false,
): Promise<{ rows: UiRow<R>[]; changedPeers: string[]; cancelled: boolean }> {
  const ordered = [...rows].sort((a, b) =>
    a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0,
  );

  for (const row of ordered) {
    const sig = sigOf(row);
    const hit = cache.get(row.id);
    if (hit && hit.sig === sig && isFinal(hit.row.e2ee_state)) continue;

    const view = await decryptRow(ctx, row);
    if (isCancelled()) return { rows: [], changedPeers: [], cancelled: true };

    cache.set(row.id, {
      sig,
      row: {
        ...row,
        content: toUiMessage(view).content,
        e2ee_state: view.state,
        e2eeAttachments: view.payload?.attachments ?? [],
        e2eeReply: safeReply(view.payload?.reply),
        e2eeForward: safeForward(view.payload?.fwd),
      },
    });
  }

  const out: UiRow<R>[] = [];
  const changed = new Set<string>();
  for (const row of rows) {
    const e = cache.get(row.id);
    if (!e) continue;
    out.push(e.row);
    if (e.row.e2ee_state === 'identity_changed' && row.sender_id !== ctx.userId) {
      changed.add(row.sender_id);
    }
  }
  return { rows: out, changedPeers: [...changed], cancelled: false };
}