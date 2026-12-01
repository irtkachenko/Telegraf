'use client';

import imageCompression from 'browser-image-compression';
import { toast } from 'sonner';
import { getCachedAttachmentUrl, seedAttachment } from '@/lib/crypto/attachment-cache';
import { type AttachmentRef, encryptFile } from '@/lib/crypto/attachments';
import {
  buildPayload,
  type CryptoCtx,
  encryptOutgoing,
  type ForwardInfo,
  type ReplyQuote,
} from '@/lib/crypto/messages';
import { queryClient } from '@/lib/query-client';
import { supabase } from '@/lib/supabase/client';
import type { Attachment, Message } from '@/types';
import { describeSendError, isRetryableSendError, withTimeout } from './send-errors';

/**
 * Черга вихідних зашифрованих повідомлень (як «outbox» у Telegram).
 *
 *  - Повідомлення з'являється в чаті одразу (годинник), поле вводу очищується.
 *  - Відправки йдуть СТРОГО по черзі: зберігається порядок повідомлень і порядок ratchet.
 *  - id повідомлення генерується один раз. Шифротекст і завантажені файли запам'ятовуються,
 *    тож повтор (автоматичний чи ручний) шле ТЕ САМЕ повідомлення з тим самим id.
 *    Якщо сервер його вже зберіг, повтор отримує 23505 (дубль ключа) і вважається успіхом:
 *    дублі неможливі навіть на поганій мережі.
 *  - Кожен мережевий крок має тайм-аут, а не «висить» вічно.
 *  - Не вдалося: бульбашка червона з кнопками «Повторити» / «Видалити», плюс toast з причиною.
 *    Тексту не губимо: він лишається в бульбашці, доки користувач не повторить чи не видалить.
 */

export type OutboxStatus = 'sending' | 'failed' | 'sent';

interface Job {
  id: string;
  chatId: string;
  recipientId: string;
  ctx: CryptoCtx;
  text: string;
  files: File[];
  replyToId: string | null;
  replyDetails: Message['reply_details'];
  /** Пересилання: вкладення оригіналу (копіюються у сховищі без повторного шифрування). */
  forwardRefs: AttachmentRef[];
  fwd: ForwardInfo | null;
  createdAt: string;
  previews: Attachment[];
  status: OutboxStatus;
  error: string | null;
  retryable: boolean;
  /** Результати вже виконаних кроків: повтор продовжує з місця збою. */
  refs?: AttachmentRef[];
  enc?: { ciphertext: string; e2ee_type: number };
}

const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
let version = 0;
let chain: Promise<void> = Promise.resolve();

function emit() {
  version++;
  for (const l of listeners) l();
}

export function subscribeOutbox(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getOutboxVersion() {
  return version;
}

/** Рядки для UI цього чату (у форматі Message, щоб їх малював звичайний MessageBubble). */
export function getOutboxMessages(chatId: string): Message[] {
  const out: Message[] = [];
  for (const j of jobs.values()) {
    if (j.chatId !== chatId) continue;
    out.push({
      id: j.id,
      client_id: j.id,
      chat_id: j.chatId,
      sender_id: j.ctx.userId,
      content: j.text,
      created_at: j.createdAt,
      updated_at: null,
      reply_to_id: j.replyToId,
      reply_details: j.replyDetails,
      attachments: j.previews,
      e2eeForward: j.fwd,
      is_encrypted: false,
      is_optimistic: j.status !== 'sent',
      send_status: j.status,
      send_error: j.error,
    } as Message);
  }
  return out;
}

function fileKind(mime: string): Attachment['type'] {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'file';
}

/** Фото стискаємо як у Telegram: менше байтів = швидше шифрування й завантаження. */
async function prepareFile(file: File): Promise<File> {
  const compressible = /^image\/(jpeg|png|webp)$/.test(file.type) && file.size > 1024 * 1024;
  if (!compressible) return file;
  try {
    const out = await imageCompression(file, {
      maxSizeMB: 1.5,
      maxWidthOrHeight: 2560,
      // Воркер бібліотеки тягне скрипт з CDN, а CSP це забороняє: стискаємо в основному потоці.
      useWebWorker: false,
      initialQuality: 0.85,
    });
    return out.size < file.size ? new File([out], file.name, { type: out.type }) : file;
  } catch {
    return file;
  }
}

/** Розміри зображення (для резервування місця в чаті); null, якщо не вдалося або не картинка. */
async function imageSize(file: Blob): Promise<{ w: number; h: number } | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bmp = await createImageBitmap(file);
    const size = { w: bmp.width, h: bmp.height };
    bmp.close();
    return size.w > 0 && size.h > 0 ? size : null;
  } catch {
    return null;
  }
}

async function uploadOne(job: Job, file: File): Promise<AttachmentRef> {
  const prepared = await prepareFile(file);
  const dims = await imageSize(prepared);
  const enc = await encryptFile(prepared);
  // Політика RLS бакета `attachments` дозволяє INSERT лише у `<chatId>/<auth.uid()>/...`.
  // Шлях `<chatId>/<файл>` давав «new row violates row-level security policy».
  const path = `${job.chatId}/${job.ctx.userId}/${crypto.randomUUID()}`;
  // ~20 с базово + 1 с на кожні 250 КБ (повільний мобільний інтернет).
  const timeoutMs = 20_000 + Math.ceil(enc.blob.size / 250_000) * 1000;
  const { error } = await withTimeout<{ error: unknown }>(
    supabase.storage.from('attachments').upload(path, enc.blob, {
      contentType: 'application/octet-stream',
      upsert: false,
    }),
    timeoutMs,
  );
  if (error) throw error;
  seedAttachment(path, prepared); // свій файл показуємо з пам'яті, без завантаження назад
  return {
    path,
    key: enc.key,
    iv: enc.iv,
    mime: enc.mime,
    size: enc.size,
    name: file.name,
    ...(dims ?? {}),
  };
}

/**
 * Пересилання файлу: у сховищі лежить шифротекст, тож достатньо скопіювати об'єкт у папку
 * цільового чату. Ключ і iv лишаються ті самі (вони їдуть у новому зашифрованому payload).
 */
async function copyOne(job: Job, ref: AttachmentRef): Promise<AttachmentRef> {
  const path = `${job.chatId}/${job.ctx.userId}/${crypto.randomUUID()}`;
  const bucket = supabase.storage.from('attachments');
  const timeoutMs = 20_000 + Math.ceil(ref.size / 250_000) * 1000;
  const copied = await withTimeout<{ error: unknown }>(bucket.copy(ref.path, path), 20_000).catch(
    (e: unknown) => ({ error: e }),
  );
  if (copied.error) {
    // copy недоступний (політики/старий сервер): завантажуємо шифротекст і кладемо як є.
    const { data, error } = await withTimeout<{ data: Blob | null; error: unknown }>(
      bucket.download(ref.path),
      timeoutMs,
    );
    if (error || !data) throw error ?? new Error('download failed');
    const up = await withTimeout<{ error: unknown }>(
      bucket.upload(path, data, { contentType: 'application/octet-stream', upsert: false }),
      timeoutMs,
    );
    if (up.error) throw up.error;
  }
  const cached = getCachedAttachmentUrl(ref.path);
  if (cached) {
    void fetch(cached)
      .then((r) => r.blob())
      .then((b) => seedAttachment(path, b))
      .catch(() => {});
  }
  return { ...ref, path };
}

/** Цитата для payload: текст батьківського повідомлення їде зашифрованим разом із відповіддю. */
function replyQuote(job: Job): ReplyQuote | null {
  const d = job.replyDetails;
  if (!job.replyToId || !d) return null;
  const text = d.content && d.content !== '🔒' && d.content !== 'Завантаження...' ? d.content : '';
  if (!text) return null;
  return { id: job.replyToId, text, sid: d.sender_id ?? null };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Офлайн: чекаємо на мережу до `ms`, замість того щоб одразу падати. */
function waitOnline(ms: number): Promise<void> {
  if (typeof window === 'undefined' || navigator.onLine !== false) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('online', done);
      clearTimeout(t);
      resolve();
    };
    const t = setTimeout(done, ms);
    window.addEventListener('online', done);
  });
}

interface RpcError {
  code?: string;
  message?: string;
}

async function insertMessage(job: Job): Promise<Message | null> {
  const enc = job.enc!;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await sleep(attempt === 1 ? 800 : attempt === 2 ? 2000 : 4000);
    await waitOnline(15_000);
    try {
      const { data, error } = await withTimeout<{ data: unknown; error: RpcError | null }>(
        supabase
          .rpc('rpc_send_message', {
            p_chat_id: job.chatId,
            p_id: job.id,
            p_content: null,
            p_reply_to_id: job.replyToId,
            p_attachments: [],
            p_client_id: job.id,
            p_is_encrypted: true,
            p_ciphertext: enc.ciphertext,
            p_e2ee_type: enc.e2ee_type,
          })
          .abortSignal(AbortSignal.timeout(15_000)),
        16_000,
      );
      if (!error) return data as unknown as Message;
      // Попередня спроба насправді дійшла (відповідь загубилась у мережі): це успіх, не дубль.
      if (error.code === '23505') return null;
      if (!isRetryableSendError(error)) throw error;
      lastError = error;
    } catch (e) {
      if (!isRetryableSendError(e)) throw e;
      lastError = e;
    }
  }
  throw lastError;
}

/** Кладемо збережений рядок у кеш одразу, не чекаючи realtime (той потім лише зіллється по id). */
function upsertIntoCache(job: Job, row: Message | null) {
  const message = {
    ...(row ?? {
      id: job.id,
      chat_id: job.chatId,
      sender_id: job.ctx.userId,
      content: null,
      created_at: job.createdAt,
      updated_at: null,
      is_encrypted: true,
      ciphertext: job.enc?.ciphertext ?? null,
      e2ee_type: job.enc?.e2ee_type ?? null,
    }),
    client_id: job.id,
    reply_to_id: job.replyToId,
    reply_details: job.replyDetails,
    attachments: [],
    is_optimistic: false,
  } as Message;

  queryClient.setQueryData<{ pages: Message[][]; pageParams: unknown[] }>(
    ['messages', job.chatId],
    (old) => {
      if (!old) return old;
      let found = false;
      const pages = old.pages.map((page) =>
        page.map((m) => {
          if (m.id !== job.id) return m;
          found = true;
          return { ...m, ...message, content: m.content ?? message.content };
        }),
      );
      if (!found) {
        const last = pages.length - 1;
        pages[last] = [...(pages[last] ?? []), message];
      }
      return { ...old, pages };
    },
  );
}

function releasePreviews(job: Job) {
  for (const p of job.previews) {
    if ((p as { cached?: boolean }).cached) continue;
    if (p.url?.startsWith('blob:')) URL.revokeObjectURL(p.url);
  }
}

async function run(job: Job) {
  job.status = 'sending';
  job.error = null;
  emit();
  try {
    await waitOnline(15_000);
    if (!job.refs) {
      job.refs = await Promise.all([
        ...job.forwardRefs.map((r) => copyOne(job, r)),
        ...job.files.map((f) => uploadOne(job, f)),
      ]);
    }
    if (job.previews.some((p) => p.uploading)) {
      // Файли вже на сервері: прибираємо лоадер з фото/файлів (новий масив, щоб UI оновився).
      job.previews = job.previews.map((p) => ({ ...p, uploading: false }));
      emit();
    }
    if (!job.enc) {
      const enc = await withTimeout(
        encryptOutgoing(
          job.ctx,
          job.recipientId,
          job.id,
          buildPayload(job.text, job.refs.length ? job.refs : undefined, {
            reply: replyQuote(job),
            fwd: job.fwd,
          }),
        ),
        20_000,
      );
      job.enc = { ciphertext: enc.ciphertext, e2ee_type: enc.e2ee_type };
    }
    const row = await insertMessage(job);
    upsertIntoCache(job, row);
    job.status = 'sent';
    emit();
    // Бульбашка outbox ховається, щойно справжній рядок з'явиться в списку (сторінка фільтрує
    // по id). Сам запис прибираємо трохи згодом, щоб не було миготіння.
    setTimeout(() => {
      if (jobs.get(job.id)?.status === 'sent') {
        jobs.delete(job.id);
        releasePreviews(job);
        emit();
      }
    }, 15_000);
  } catch (e) {
    job.status = 'failed';
    job.error = describeSendError(e);
    job.retryable = isRetryableSendError(e);
    emit();
    toast.error('Повідомлення не надіслано', {
      id: `send-${job.id}`,
      description: job.error,
      action: { label: 'Повторити', onClick: () => retryOutgoing(job.id) },
    });
  }
}

function schedule(job: Job) {
  job.status = 'sending';
  emit();
  chain = chain.then(() => run(job)).catch(() => {});
}

export function enqueueEncryptedMessage(args: {
  chatId: string;
  recipientId: string;
  ctx: CryptoCtx;
  text: string;
  files: File[];
  replyToId?: string | null;
  replyDetails?: Message['reply_details'];
  forwardRefs?: AttachmentRef[];
  fwd?: ForwardInfo | null;
}): string {
  const id = crypto.randomUUID();
  const job: Job = {
    id,
    chatId: args.chatId,
    recipientId: args.recipientId,
    ctx: args.ctx,
    text: args.text,
    files: args.files,
    replyToId: args.replyToId ?? null,
    replyDetails: args.replyDetails ?? null,
    forwardRefs: args.forwardRefs ?? [],
    fwd: args.fwd ?? null,
    createdAt: new Date().toISOString(),
    previews: [
      ...(args.forwardRefs ?? [])
        // Медіа без розшифрованої копії в пам'яті показати нічим: з'явиться після відправки.
        .filter((r) => fileKind(r.mime) === 'file' || getCachedAttachmentUrl(r.path))
        .map((r) => ({
          id: crypto.randomUUID(),
          type: fileKind(r.mime),
          // Власний blob з кешу; releasePreviews його не відкликає (кешем керує LRU).
          url: getCachedAttachmentUrl(r.path) ?? '',
          metadata: { name: r.name ?? 'file', size: r.size },
          uploading: true,
          cached: true,
        })),
      ...args.files.map((f) => ({
        id: crypto.randomUUID(),
        type: fileKind(f.type),
        url: URL.createObjectURL(f),
        metadata: { name: f.name, size: f.size },
        uploading: true,
      })),
    ] as Attachment[],
    status: 'sending',
    error: null,
    retryable: true,
  };
  jobs.set(id, job);
  schedule(job);
  return id;
}

export function retryOutgoing(id: string) {
  const job = jobs.get(id);
  if (!job || job.status !== 'failed') return;
  toast.dismiss(`send-${id}`);
  schedule(job);
}

export function discardOutgoing(id: string) {
  const job = jobs.get(id);
  if (!job || job.status === 'sending') return;
  toast.dismiss(`send-${id}`);
  jobs.delete(id);
  releasePreviews(job);
  emit();
}

// Мережа повернулась: самі повторюємо те, що впало через мережу (як Telegram).
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    for (const job of jobs.values()) {
      if (job.status === 'failed' && job.retryable) retryOutgoing(job.id);
    }
  });
}
