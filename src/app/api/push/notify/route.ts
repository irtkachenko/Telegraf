import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { sendNotification, setVapidDetails } from 'web-push';
import { isAllowedPushEndpoint } from '@/lib/push-endpoint';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type StoredSubscription = {
  id: string;
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
};

type MessageRecord = {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string | null;
  attachments: unknown;
};

type WebhookPayload = {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  table: string;
  record: MessageRecord;
};

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

interface ChatRow {
  user_id: string;
  recipient_id: string | null;
  user_last_read_id: string | null;
  recipient_last_read_id: string | null;
}

async function getChat(chatId: string): Promise<ChatRow | null> {
  const { data } = await supabaseAdmin
    .from('chats')
    .select('user_id, recipient_id, user_last_read_id, recipient_last_read_id')
    .eq('id', chatId)
    .single<ChatRow>();
  return data ?? null;
}

/** Скільки непрочитаних повідомлень у цьому чаті для отримувача (щоб сповіщення казало «N нових}\)). */
async function unreadInChat(chatId: string, recipientId: string, chat: ChatRow): Promise<number> {
  const lastReadId =
    chat.user_id === recipientId ? chat.user_last_read_id : chat.recipient_last_read_id;
  let query = supabaseAdmin
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('chat_id', chatId)
    .neq('sender_id', recipientId);
  if (lastReadId) {
    const { data: read } = await supabaseAdmin
      .from('messages')
      .select('created_at')
      .eq('id', lastReadId)
      .maybeSingle<{ created_at: string }>();
    if (read?.created_at) query = query.gt('created_at', read.created_at);
  }
  const { count } = await query;
  return Math.max(1, count ?? 1);
}

export async function POST(req: Request) {
  // 1. Авторизація вебхука (Supabase надходить без cookie-сесії; захист — x-webhook-secret)
  const secret = process.env.PUSH_WEBHOOK_SECRET;
  const got = req.headers.get('x-webhook-secret') ?? '';
  if (!(secret && safeEqual(got, secret))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  // 2. Тільки нові повідомлення
  const payload = (await req.json().catch(() => null)) as WebhookPayload | null;
  if (!payload || payload.type !== 'INSERT' || payload.table !== 'messages') {
    return NextResponse.json({ skipped: 'not_a_new_message' });
  }
  const msg = payload.record;

  // 3. Отримувач
  const chat = await getChat(msg.chat_id);
  const recipientId = chat
    ? chat.user_id === msg.sender_id
      ? chat.recipient_id
      : chat.user_id
    : null;
  if (!(chat && recipientId) || recipientId === msg.sender_id) {
    return NextResponse.json({ skipped: 'no_recipient' });
  }

  // 4. Відправник (ім'я + аватар)
  const { data: sender } = await supabaseAdmin
    .from('users')
    .select('name, image')
    .eq('id', msg.sender_id)
    .single();

  // 5. Підписки отримувача (subscription зберігається як jsonb з повним об'єктом PushSubscription)
  const { data: subs } = await supabaseAdmin
    .from('user_push_subscriptions')
    .select('id, subscription')
    .eq('user_id', recipientId);

  if (!subs?.length) return NextResponse.json({ skipped: 'no_subscriptions' });

  // 6. Відправка
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const contact = process.env.VAPID_CONTACT_EMAIL
    ? `mailto:${process.env.VAPID_CONTACT_EMAIL}`
    : siteUrl?.startsWith('https://')
      ? siteUrl
      : null;
  if (!(contact && process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)) {
    console.error('[push] VAPID is not configured (VAPID_CONTACT_EMAIL / keys)');
    return NextResponse.json({ error: 'push_not_configured' }, { status: 500 });
  }
  setVapidDetails(contact, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);

  // ПРИВАТНІСТЬ: текст повідомлення в пуш НЕ кладемо. Повідомлення зашифровані наскрізно (сервер
  // бачить лише шифротекст), а пуш проходить через Google/Apple/Mozilla. Лише хто й скільки.
  const count = await unreadInChat(msg.chat_id, recipientId, chat);
  const body = JSON.stringify({
    type: 'new_message',
    chatId: msg.chat_id,
    messageId: msg.id,
    senderName: sender?.name ?? 'Нове повідомлення',
    senderAvatar: sender?.image ?? null,
    body: 'Нове повідомлення',
    count,
    url: `/chat/${msg.chat_id}`,
  });

  // Захист від SSRF: шлемо лише на відомі push-сервіси; решту рядків прибираємо.
  const invalidIds = subs
    .filter((s) => !isAllowedPushEndpoint((s.subscription as { endpoint?: string })?.endpoint))
    .map((s) => s.id);
  const validSubs = subs.filter((s) => !invalidIds.includes(s.id));
  if (invalidIds.length) {
    await supabaseAdmin.from('user_push_subscriptions').delete().in('id', invalidIds);
  }

  const results = await Promise.allSettled(
    validSubs.map((s) => {
      const sub = s.subscription as StoredSubscription['subscription'];
      return sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
        },
        body,
        { TTL: 60 * 60 * 24, urgency: 'high', timeout: 10_000 },
        // Не ставимо `topic`: кожен пуш має дійти, лічильник рахує service worker.
      );
    }),
  );

  // 7. Прибрати мертві підписки (користувач відкликав дозвіл / видалив PWA)
  const deadIds: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      const code = (r.reason as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) deadIds.push(validSubs[i].id);
    }
  });
  if (deadIds.length) {
    await supabaseAdmin.from('user_push_subscriptions').delete().in('id', deadIds);
  }

  return NextResponse.json({
    sent: results.filter((r) => r.status === 'fulfilled').length,
    removed: deadIds.length + invalidIds.length,
  });
}
