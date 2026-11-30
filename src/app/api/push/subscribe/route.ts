import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { type NextRequest, NextResponse } from 'next/server';
import { isAllowedPushEndpoint, parseSubscriptionBody } from '@/lib/push-endpoint';
import { createClient } from '@/lib/supabase/server';
import { getServiceRoleKey } from '@/lib/supabase/service-role';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

function getAdminClient() {
  const serviceRoleKey = getServiceRoleKey();
  if (!serviceRoleKey) return null;
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function authedUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: NO_STORE });

/** Стан підписок користувача. `?endpoint=` додає перевірку конкретного пристрою (matchedEndpoint). */
export async function GET(request: NextRequest) {
  try {
    const user = await authedUser();
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const admin = getAdminClient();
    if (!admin) return json({ error: 'Server is not configured' }, 500);

    const endpoint = request.nextUrl.searchParams.get('endpoint');
    const { data: rows, error } = await admin
      .from('user_push_subscriptions')
      .select('id, subscription')
      .eq('user_id', user.id);
    if (error) {
      console.error('[push] status query failed:', error.message);
      return json({ error: 'Failed to check subscription' }, 500);
    }

    const hasAny = (rows?.length ?? 0) > 0;
    if (!endpoint) return json({ subscribed: hasAny, matchedEndpoint: hasAny });
    const matched = rows?.some(
      (r: { subscription?: { endpoint?: string } }) => r.subscription?.endpoint === endpoint,
    );
    return json({ subscribed: hasAny, matchedEndpoint: !!matched });
  } catch (e) {
    console.error('[push] status error:', e instanceof Error ? e.message : e);
    return json({ error: 'Internal server error' }, 500);
  }
}

/** Зберегти підписку цього пристрою. Приймає `{subscription}` або «голий» PushSubscription.toJSON(). */
export async function POST(request: Request) {
  try {
    const user = await authedUser();
    if (!user) return json({ error: 'Unauthorized' }, 401);

    const body = await request.json().catch(() => null);
    const sub = parseSubscriptionBody(body);
    if (!sub) return json({ error: 'Invalid subscription payload' }, 400);

    const admin = getAdminClient();
    if (!admin) return json({ error: 'Server is not configured' }, 500);

    // delete + insert замість ON CONFLICT: працює незалежно від того, який унікальний індекс розгорнуто.
    const { error: delError } = await admin
      .from('user_push_subscriptions')
      .delete()
      .eq('user_id', user.id)
      .filter('subscription->>endpoint', 'eq', sub.endpoint);
    if (delError) {
      console.error('[push] clear old failed:', delError.message);
      return json({ error: 'Failed to save subscription' }, 500);
    }

    const { error: insError } = await admin
      .from('user_push_subscriptions')
      .insert({ user_id: user.id, subscription: sub });
    if (insError) {
      console.error('[push] insert failed:', insError.message);
      return json({ error: 'Failed to save subscription' }, 500);
    }
    return json({ success: true });
  } catch (e) {
    console.error('[push] subscribe error:', e instanceof Error ? e.message : e);
    return json({ error: 'Internal server error' }, 500);
  }
}

/**
 * Видалити підписку ЦЬОГО пристрою. `endpoint` обов'язковий: раніше виклик без нього
 * видаляв підписки всіх пристроїв користувача.
 */
export async function DELETE(request: NextRequest) {
  try {
    const user = await authedUser();
    if (!user) return json({ error: 'Unauthorized' }, 401);

    const endpoint = request.nextUrl.searchParams.get('endpoint');
    if (!isAllowedPushEndpoint(endpoint)) return json({ error: 'endpoint is required' }, 400);

    const admin = getAdminClient();
    if (!admin) return json({ error: 'Server is not configured' }, 500);

    const { error } = await admin
      .from('user_push_subscriptions')
      .delete()
      .eq('user_id', user.id)
      .filter('subscription->>endpoint', 'eq', endpoint);
    if (error) {
      console.error('[push] delete failed:', error.message);
      return json({ error: 'Failed to delete subscription' }, 500);
    }
    return json({ success: true });
  } catch (e) {
    console.error('[push] unsubscribe error:', e instanceof Error ? e.message : e);
    return json({ error: 'Internal server error' }, 500);
  }
}
