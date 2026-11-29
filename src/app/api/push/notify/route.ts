import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { sendNotification, setVapidDetails } from 'web-push';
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

// У 1:1 чаті отримувач — «інший» учасник (хто не є відправником).
async function getRecipientId(chatId: string, senderId: string): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from('chats')
    .select('user_id, recipient_id')
    .eq('id', chatId)
    .single<{ user_id: string; recipient_id: string | null }>();
  if (!data) return null;
  return data.user_id === senderId ? data.recipient_id : data.user_id;
}

function buildBody(msg: MessageRecord): string {
  const text = msg.content?.trim();
  if (text) return text.length > 140 ? `${text.slice(0, 137)}…` : text;
  return '📎 Вкладення';
}

export async function POST(req: Request) {
  // 1. Авторизація вебхука (Supabase надходить без cookie-сесії; захист — x-webhook-secret)
  const secret = process.env.PUSH_WEBHOOK_SECRET;
  const got = req.headers.get('x-webhook-secret') ?? '';
  if (!secret || !safeEqual(got, secret)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  // 2. Тільки нові повідомлення
  const payload = (await req.json().catch(() => null)) as WebhookPayload | null;
  if (!payload || payload.type !== 'INSERT' || payload.table !== 'messages') {
    return NextResponse.json({ skipped: 'not_a_new_message' });
  }
  const msg = payload.record;

  // 3. Отримувач
  const recipientId = await getRecipientId(msg.chat_id, msg.sender_id);
  if (!recipientId || recipientId === msg.sender_id) {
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
  setVapidDetails(
    `mailto:${process.env.VAPID_CONTACT_EMAIL}`,
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );

  const body = JSON.stringify({
    type: 'new_message',
    chatId: msg.chat_id,
    messageId: msg.id,
    senderName: sender?.name ?? 'Нове повідомлення',
    senderAvatar: sender?.image ?? null,
    body: buildBody(msg),
    url: `/chat/${msg.chat_id}`,
  });

  const results = await Promise.allSettled(
    subs.map((s) => {
      const sub = s.subscription as StoredSubscription['subscription'];
      return sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
        },
        body,
        { TTL: 60 * 60 * 24, urgency: 'high' },
        // Не ставимо `topic`: кожен пуш має дійти, лічильник рахує service worker.
      );
    }),
  );

  // 7. Прибрати мертві підписки (користувач відкликав дозвіл / видалив PWA)
  const deadIds: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      const code = (r.reason as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) deadIds.push(subs[i].id);
    }
  });
  if (deadIds.length) {
    await supabaseAdmin.from('user_push_subscriptions').delete().in('id', deadIds);
  }

  return NextResponse.json({
    sent: results.filter((r) => r.status === 'fulfilled').length,
    removed: deadIds.length,
  });
}
