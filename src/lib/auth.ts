'use client';

import { createClient } from '@/lib/supabase/client';
import { isNativeApp, NATIVE_AUTH_REDIRECT } from '@/lib/native/platform';
import { unregisterPush } from '@/lib/native/push';
import { handleError } from '@/shared/lib/error-handler';
import { AuthError, DatabaseError } from '@/shared/lib/errors';

export async function handleSignIn() {
  try {
    const supabase = createClient();
    // У додатку вхід іде в системному браузері (Google забороняє OAuth у WebView),
    // а повернення в додаток - через deep link (див. NativeAuthBridge).
    const native = isNativeApp();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: native ? NATIVE_AUTH_REDIRECT : `${window.location.origin}/auth/callback`,
        skipBrowserRedirect: native,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });

    if (error) {
      handleError(
        new AuthError(error.message, 'SIGN_IN_ERROR', error.status),
        'Auth',
        { enableToast: true },
      );
      return;
    }
    if (native && data?.url) {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url: data.url });
    }
  } catch (err) {
    handleError(
      err instanceof Error ? err : new AuthError('Невідома помилка входу', 'SIGN_IN_ERROR', 500),
      'Auth',
      { enableToast: true },
    );
  }
}

export async function handleSignOut() {
  const supabase = createClient();

  // Update status before sign out
  try {
    await supabase.rpc('update_last_seen');
  } catch {
    handleError(
      new DatabaseError(
        'Failed to update last seen on sign out',
        'update_last_seen',
        'UPDATE_LAST_SEEN_ERROR',
        500,
      ),
      'Auth',
      { enableToast: false },
    );
  }

  // Додаток більше не повинен отримувати пуші цього акаунта.
  await unregisterPush();

  const { error } = await supabase.auth.signOut();

  if (error) {
    throw new AuthError(error.message, 'SIGN_OUT_ERROR', error.status);
  } else {
    window.location.href = '/';
  }
}
