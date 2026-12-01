'use client';

import { createBrowserClient } from '@supabase/ssr';
import { handleError } from '@/shared/lib/error-handler';

let client: ReturnType<typeof createBrowserClient> | null = null;

/** Запити, помилки яких показує сам виклик (черга outbox, реакції, закріплення). */
const SELF_HANDLED = [
  '/rest/v1/rpc/rpc_send_message',
  '/storage/v1/object/attachments/',
  '/storage/v1/object/copy',
  '/rest/v1/message_reactions',
  '/rest/v1/rpc/rpc_toggle_reaction',
  '/rest/v1/rpc/rpc_pin_message',
];

function isOutboxRequest(url: string): boolean {
  return SELF_HANDLED.some((p) => url.includes(p));
}

export function createClient() {
  // Return existing client if already created in browser
  if (typeof window !== 'undefined' && client) return client;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  if (!(supabaseUrl && supabaseAnonKey)) {
    console.error('Missing Supabase environment variables');
    return null;
  }

  const newClient = createBrowserClient(supabaseUrl, supabaseAnonKey, {
    // Harden the session cookies: HTTPS-only in production, same-site scoped.
    // httpOnly is intentionally left off — the @supabase/ssr browser client reads
    // this cookie via document.cookie to restore the session.
    cookieOptions: {
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    },
    global: {
      fetch: async (url, options) => {
        // Check if we want to disable toast for this specific request
        const skipToast =
          (options?.headers &&
            (options.headers as Record<string, string>)['x-skip-toast'] === 'true') ||
          // Відправку повідомлень і вкладень обробляє черга outbox: вона сама повторює запити
          // і показує одну зрозумілу помилку, тож загальний toast тут лише дублював би її.
          isOutboxRequest(String(url));

        const response = await fetch(url, options);

        if (!(response.ok || skipToast)) {
          if (response.status === 401) return response;

          try {
            const errorData = await response.clone().json();
            const message =
              errorData?.message || errorData?.error_description || response.statusText;

            const error = new Error(`HTTP ${response.status}: ${message}`) as Error & {
              status: number;
            };
            error.status = response.status;
            handleError(error, 'SupabaseFetch');
          } catch {
            const error = new Error(`HTTP ${response.status}: ${response.statusText}`) as Error & {
              status: number;
            };
            error.status = response.status;
            handleError(error, 'SupabaseFetch');
          }
        }

        return response;
      },
    },
  });

  if (typeof window !== 'undefined') client = newClient;
  return newClient;
}

export const supabase = createClient();
