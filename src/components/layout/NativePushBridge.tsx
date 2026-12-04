'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { isNativeApp } from '@/lib/native/platform';
import { setupPush } from '@/lib/native/push';

/** У нативному додатку реєструє FCM-токен після входу й відкриває чат по торканню сповіщення. */
export default function NativePushBridge({ userId }: { userId: string }) {
  const router = useRouter();

  // biome-ignore lint/correctness/useExhaustiveDependencies: userId перереєстровує токен при зміні акаунта
  useEffect(() => {
    if (!isNativeApp()) return;
    let off: (() => void) | undefined;
    let cancelled = false;
    setupPush(({ chatId }) => router.push(chatId ? `/chat/${chatId}` : '/chat'))
      .then((remove) => {
        if (cancelled) remove();
        else off = remove;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      off?.();
    };
  }, [userId, router]);

  return null;
}
