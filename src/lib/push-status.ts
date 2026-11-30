/**
 * Єдине джерело правди про стан сповіщень. Стан складається з ТРЬОХ незалежних речей:
 *  1) дозвіл браузера (Notification.permission),
 *  2) підписка в самому браузері (PushManager),
 *  3) підписка на нашому сервері (рядок у user_push_subscriptions для цього endpoint).
 * «Увімкнено» лише коли вірні всі три.
 */
export type PushStatus =
  | 'unsupported' // браузер не вміє push
  | 'blocked' // дозвіл відхилено в налаштуваннях браузера/телефона
  | 'off' // немає підписки (дозвіл ще не просили або вже є, але не підписані)
  | 'out_of_sync' // підписка в браузері є, а на сервері її немає або не вдалось перевірити
  | 'on';

export interface PushFacts {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  hasSubscription: boolean;
  /** true/false = відповідь сервера; null = не вдалося дізнатись (мережа, помилка). */
  serverHasEndpoint: boolean | null;
}

export function derivePushStatus(f: PushFacts): PushStatus {
  if (!f.supported) return 'unsupported';
  if (f.permission === 'denied') return 'blocked';
  if (!f.hasSubscription || f.permission !== 'granted') return 'off';
  return f.serverHasEndpoint === true ? 'on' : 'out_of_sync';
}
