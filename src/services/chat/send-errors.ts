/** Помилки відправки: тайм-аут, класифікація (чи варто повторювати) і текст для людини. */

export class SendTimeoutError extends Error {
  constructor() {
    super('timeout');
    this.name = 'SendTimeoutError';
  }
}

/** Не даємо мережевому кроку «висіти» вічно (запит без відповіді на поганій мережі). */
export function withTimeout<T>(p: Promise<T> | PromiseLike<T>, ms: number): Promise<Awaited<T>> {
  return new Promise<Awaited<T>>((resolve, reject) => {
    const t = setTimeout(() => reject(new SendTimeoutError()), ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

interface ErrLike {
  name?: string;
  code?: string;
  status?: number;
  statusCode?: number | string;
  message?: string;
  error?: string;
}

function parts(e: unknown): { code: string; status: number; text: string; name: string } {
  const x = (e && typeof e === 'object' ? e : {}) as ErrLike;
  const status = Number(x.status ?? x.statusCode ?? 0) || 0;
  const text = `${x.message ?? ''} ${x.error ?? ''} ${typeof e === 'string' ? e : ''}`.toLowerCase();
  return { code: String(x.code ?? ''), status, text, name: x.name ?? '' };
}

/** Мережа/тайм-аут/5xx: повтор має сенс. Права доступу, валідація: ні. */
export function isRetryableSendError(e: unknown): boolean {
  if (e instanceof SendTimeoutError) return true;
  const { code, status, text, name } = parts(e);
  if (name === 'TypeError' || name === 'AbortError') return true; // fetch failed / обрив
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed/.test(text)) {
    return true;
  }
  if (status === 0 && !code) return true;
  if (status >= 500 || status === 408 || status === 429) return true;
  if (code === 'P0001' && /rate|limit|забагато/.test(text)) return true;
  return false;
}

export function describeSendError(e: unknown): string {
  if (e instanceof SendTimeoutError) {
    return 'Сервер довго не відповідає. Перевірте з’єднання: повідомлення можна повторити.';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Немає інтернету. Надішлемо, щойно з’єднання повернеться.';
  }
  const { code, status, text } = parts(e);
  if (/row-level security|rls|42501|forbidden|not a participant/.test(text) || code === '42501') {
    return 'Немає доступу до цього чату або сховища файлів.';
  }
  if (status === 413 || /payload too large|exceeded the maximum|too large/.test(text)) {
    return 'Файл завеликий для завантаження.';
  }
  if (status === 429 || /rate limit|too many|забагато/.test(text)) {
    return 'Забагато запитів. Зачекайте трохи і повторіть.';
  }
  if (status === 401 || /jwt|not authenticated|unauthorized/.test(text)) {
    return 'Сесія завершилась. Оновіть сторінку або увійдіть знову.';
  }
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed/.test(text)) {
    return 'Проблема зі з’єднанням. Повідомлення можна повторити.';
  }
  if (/bundle|prekey|session|identity/.test(text)) {
    return 'Не вдалося встановити зашифровану сесію зі співрозмовником.';
  }
  return 'Не вдалося надіслати повідомлення. Спробуйте ще раз.';
}
