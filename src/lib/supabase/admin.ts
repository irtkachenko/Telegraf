import { createClient } from '@supabase/supabase-js';
import { getServiceRoleKey } from './service-role';

/**
 * Supabase admin client (service role). ТІЛЬКИ для серверного коду
 * (route handlers, API routes). Ніколи не імпортувати з клієнтських компонентів.
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceRoleKey = getServiceRoleKey();

if (!serviceRoleKey) {
  throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured');
}

export const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
