/**
 * Усі операції зі станом ratchet мають виконуватися по одній і не паралельно
 * у різних вкладках — інакше стан сесії псується.
 * У браузері використовуємо Web Locks API, у тестах (Node) — локальна черга.
 */
let chain: Promise<unknown> = Promise.resolve();

export function withCryptoLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks?.request) {
    return locks.request('telegraf-e2ee', fn) as Promise<T>;
  }
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}
