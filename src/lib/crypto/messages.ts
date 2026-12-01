import type { AttachmentRef } from './attachments';
import type { FetchBundle } from './bundle';
import { getPlain, putPlain } from './plain-cache';
import { decryptFrom, encryptFor } from './session';
import type { IdbSignalStore } from './store';

/** Цитата повідомлення, на яке відповідають: їде всередині шифротексту, сервер її не бачить. */
export interface ReplyQuote {
  id: string;
  /** Короткий текст батьківського повідомлення (до 200 символів). */
  text: string;
  /** Автор батьківського повідомлення. */
  sid?: string | null;
}

/** «Переслано від …» */
export interface ForwardInfo {
  name: string;
}

export interface MessagePayload {
  v: 1;
  text: string;
  attachments?: AttachmentRef[];
  reply?: ReplyQuote;
  fwd?: ForwardInfo;
}

/** ADAPT: приведено до реальних колонок таблиці messages проєкту. */
export interface MessageRow {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string | null;
  is_encrypted: boolean;
  ciphertext: string | null;
  e2ee_type: number | null;
}

export type E2EEState = 'plain' | 'ok' | 'unavailable' | 'failed' | 'identity_changed';

export interface ViewMessage<R extends MessageRow = MessageRow> {
  row: R;
  payload: MessagePayload | null;
  state: E2EEState;
}

export interface CryptoCtx {
  userId: string;
  store: IdbSignalStore;
  fetchBundle: FetchBundle;
}

const PLACEHOLDER: Record<Exclude<E2EEState, 'plain' | 'ok'>, string> = {
  unavailable: '🔒 Повідомлення недоступне на цьому пристрої',
  failed: '⚠️ Не вдалося розшифрувати повідомлення',
  identity_changed: '⚠️ Ключ безпеки співрозмовника змінився',
};

/** Мінімальна зміна UI: той самий рядок messages, але content = розшифрований текст. */
export function toUiMessage<R extends MessageRow>(v: ViewMessage<R>) {
  const text =
    v.state === 'plain' || v.state === 'ok' ? (v.payload?.text ?? '') : PLACEHOLDER[v.state];
  return {
    ...v.row,
    content: text,
    attachments: v.payload?.attachments ?? [],
    e2ee_state: v.state,
  };
}

export const REPLY_QUOTE_MAX = 200;

export function buildPayload(
  text: string,
  attachments?: AttachmentRef[],
  extra?: { reply?: ReplyQuote | null; fwd?: ForwardInfo | null },
): MessagePayload {
  const reply = extra?.reply
    ? { ...extra.reply, text: extra.reply.text.slice(0, REPLY_QUOTE_MAX) }
    : null;
  return {
    v: 1,
    text,
    ...(attachments?.length ? { attachments } : {}),
    ...(reply ? { reply } : {}),
    ...(extra?.fwd ? { fwd: extra.fwd } : {}),
  };
}

export async function encryptOutgoing(
  ctx: CryptoCtx,
  recipientId: string,
  messageId: string,
  payload: MessagePayload,
) {
  const json = JSON.stringify(payload);
  const out = await encryptFor(ctx.store, recipientId, json, ctx.fetchBundle);
  await putPlain(ctx.userId, messageId, json); // кеш власного повідомлення
  return { is_encrypted: true, content: null, ciphertext: out.ciphertext, e2ee_type: out.type };
}

// fetch + realtime можуть прийти одночасно: друга розшифровка зламала б ratchet.
const inflight = new Map<string, Promise<ViewMessage<MessageRow>>>();

export function decryptRow<R extends MessageRow>(ctx: CryptoCtx, row: R): Promise<ViewMessage<R>> {
  if (!row.is_encrypted || !row.ciphertext) {
    return Promise.resolve({ row, payload: { v: 1, text: row.content ?? '' }, state: 'plain' });
  }
  const key = `${ctx.userId}:${row.id}`;
  let p = inflight.get(key);
  if (!p) {
    p = doDecrypt(ctx, row).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p as Promise<ViewMessage<R>>;
}

async function doDecrypt(ctx: CryptoCtx, row: MessageRow): Promise<ViewMessage<MessageRow>> {
  const cached = await getPlain(ctx.userId, row.id);
  if (cached) return { row, payload: JSON.parse(cached), state: 'ok' };

  if (row.sender_id === ctx.userId) return { row, payload: null, state: 'unavailable' };

  try {
    const json = await decryptFrom(
      ctx.store,
      row.sender_id,
      row.ciphertext as string,
      row.e2ee_type ?? 1,
    );
    await putPlain(ctx.userId, row.id, json);
    return { row, payload: JSON.parse(json), state: 'ok' };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return {
      row,
      payload: null,
      state: code === 'IDENTITY_CHANGED' ? 'identity_changed' : 'failed',
    };
  }
}
