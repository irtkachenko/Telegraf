/**
 * Спільне сховище події `beforeinstallprompt`.
 *
 * Браузер видає цю подію ОДИН раз і без прив'язки до компонента. Раніше кожна кнопка слухала її
 * сама, тож якщо подія приходила до монтування кнопки (або кнопка була на іншій сторінці), її
 * губили, і замість системного вікна встановлення користувач бачив підказку «зайдіть в меню».
 * Тепер подію ловить одне глобальне сховище, а будь-яка кнопка просто викликає prompt().
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaInstallSnapshot {
  /** Є збережена подія: можна показати системне вікно встановлення одразу. */
  canPrompt: boolean;
  installed: boolean;
}

export type PwaPromptResult = 'accepted' | 'dismissed' | 'unavailable';

type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

export function createPwaInstallStore(target: Target) {
  let deferred: BeforeInstallPromptEvent | null = null;
  let installed = false;
  let snapshot: PwaInstallSnapshot = { canPrompt: false, installed: false };
  const listeners = new Set<() => void>();

  const emit = () => {
    snapshot = { canPrompt: deferred !== null && !installed, installed };
    console.log('[pwa-install] emit snapshot:', snapshot);
    for (const l of listeners) l();
  };

  const subscribe = (l: () => void) => {
    listeners.add(l);
    console.log('[pwa-install] new subscriber, total:', listeners.size);
    return () => {
      listeners.delete(l);
      console.log('[pwa-install] subscriber removed, total:', listeners.size);
    };
  };

  target.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault(); // не даємо браузеру показати міні-банер: показуємо за кліком на нашу кнопку
    deferred = e as BeforeInstallPromptEvent;
    console.log('[pwa-install] beforeinstallprompt RECEIVED, deferred set:', !!deferred);
    emit();
  });
  target.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    console.log('[pwa-install] appinstalled RECEIVED');
    emit();
  });

  /** Чекає на подію до `ms` мс (вона може прийти трохи пізніше за клік). */
  const waitForEvent = (ms: number) =>
    new Promise<void>((resolve) => {
      if (deferred) {
        console.log('[pwa-install] waitForEvent: deferred already present, resolving immediately');
        return resolve();
      }
      console.log('[pwa-install] waitForEvent: waiting for beforeinstallprompt, ms=', ms);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const unsubscribe = subscribe(() => {
        if (!deferred) return;
        if (timer) clearTimeout(timer);
        unsubscribe();
        console.log('[pwa-install] waitForEvent: deferred arrived via subscriber, resolving');
        resolve();
      });
      timer = setTimeout(() => {
        unsubscribe();
        console.log(
          '[pwa-install] waitForEvent: TIMEOUT after',
          ms,
          'ms, deferred still:',
          !!deferred,
        );
        resolve();
      }, ms);
    });

  return {
    subscribe,
    getSnapshot: () => snapshot,
    /**
     * Показує системне вікно встановлення. Викликати з обробника кліку.
     * 'unavailable': браузер не дав подію (iOS, Firefox, вже встановлено, або Chrome тимчасово
     * не пропонує після відмови): тоді показуємо ручну підказку.
     */
    async prompt(waitMs = 2500): Promise<PwaPromptResult> {
      console.log(
        '[pwa-install] prompt() called, waitMs=',
        waitMs,
        'deferred present:',
        !!deferred,
      );
      if (!deferred) await waitForEvent(waitMs);
      const event = deferred;
      if (!event) {
        console.log('[pwa-install] prompt() -> UNAVAILABLE (no deferred after wait)');
        return 'unavailable';
      }
      deferred = null; // подію можна використати лише раз
      emit();
      console.log('[pwa-install] prompt() calling event.prompt()');
      await event.prompt();
      const choice = await event.userChoice;
      console.log('[pwa-install] prompt() userChoice:', choice.outcome);
      if (choice.outcome === 'accepted') {
        installed = true;
        emit();
      }
      return choice.outcome;
    },
  };
}

export type PwaInstallStore = ReturnType<typeof createPwaInstallStore>;

let store: PwaInstallStore | null = null;

/** Єдиний екземпляр на вкладку; на сервері повертає null. */
export function getPwaInstallStore(): PwaInstallStore | null {
  if (typeof window === 'undefined') return null;
  store ??= createPwaInstallStore(window);
  return store;
}

/**
 * Ініціалізуємо сховище одразу на клієнті, щоб не пропустити
 * `beforeinstallprompt`, який може надійти до монтування будь-якого компонента.
 */
if (typeof window !== 'undefined') {
  getPwaInstallStore();
}
