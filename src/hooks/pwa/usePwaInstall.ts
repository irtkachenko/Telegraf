'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { getPwaInstallStore, type PwaInstallSnapshot } from '@/lib/pwa-install';

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;

  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    ('standalone' in window.navigator && window.navigator.standalone === true)
  );
}

function isIosDevice(): boolean {
  if (typeof window === 'undefined') return false;

  const userAgent = window.navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(userAgent);
}

function getManualInstallMessage(): string {
  if (typeof window === 'undefined') {
    return 'Відкрийте меню браузера і виберіть встановлення додатка.';
  }

  const userAgent = window.navigator.userAgent.toLowerCase();

  if (isIosDevice()) {
    return 'На iPhone або iPad натисніть Поділитися і виберіть На екран Домівки.';
  }

  if (userAgent.includes('firefox')) {
    return 'Відкрийте меню браузера і виберіть Встановити або Додати на головний екран.';
  }

  if (userAgent.includes('edg/')) {
    return 'Відкрийте меню Edge і виберіть Apps, а потім Install this site as an app.';
  }

  return 'Відкрийте меню браузера і виберіть Встановити додаток або Додати на головний екран.';
}

const SERVER_SNAPSHOT: PwaInstallSnapshot = { canPrompt: false, installed: false };
const noopSubscribe = () => () => {};

export function usePwaInstall() {
  const store = getPwaInstallStore();
  console.log(
    '[usePwaInstall] hook init, store present:',
    !!store,
    'isIos:',
    isIosDevice(),
    'standalone:',
    isStandaloneMode(),
  );
  const snap = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getSnapshot : () => SERVER_SNAPSHOT,
    () => SERVER_SNAPSHOT,
  );
  console.log('[usePwaInstall] initial snapshot:', snap);
  const [standalone, setStandalone] = useState(() => isStandaloneMode());
  const [isIos] = useState(() => isIosDevice());
  const [isPrompting, setIsPrompting] = useState(false);
  const [installUnavailableReason, setInstallUnavailableReason] = useState<string | null>(null);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const onChange = () => {
      const next = isStandaloneMode();
      console.log('[usePwaInstall] display-mode change -> standalone:', next);
      setStandalone(next);
    };
    mediaQuery.addEventListener('change', onChange);
    return () => mediaQuery.removeEventListener('change', onChange);
  }, []);

  const isInstalled = standalone || snap.installed;

  const install = useCallback(async () => {
    console.log(
      '[usePwaInstall] install() called, isInstalled:',
      isInstalled,
      'isIos:',
      isIos,
      'store:',
      !!store,
    );
    if (isInstalled) return true;
    setInstallUnavailableReason(null);

    // iOS не дає програмно встановити PWA: лише підказка.
    if (isIos || !store) {
      setInstallUnavailableReason(getManualInstallMessage());
      console.log('[usePwaInstall] install() -> unavailable (iOS or no store)');
      return false;
    }

    setIsPrompting(true);
    try {
      const result = await store.prompt();
      console.log('[usePwaInstall] store.prompt() returned:', result);
      if (result === 'accepted') return true;
      setInstallUnavailableReason(
        result === 'dismissed' ? 'Встановлення скасовано.' : getManualInstallMessage(),
      );
      console.log('[usePwaInstall] install() -> result:', result);
      return false;
    } finally {
      setIsPrompting(false);
    }
  }, [isInstalled, isIos, store]);

  return {
    canInstall: snap.canPrompt && !isInstalled,
    install,
    installUnavailableReason,
    isInstalled,
    isIos,
    isPrompting,
  };
}

export { isStandaloneMode };
