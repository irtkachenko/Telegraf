'use client';

import { useEffect } from 'react';
import { getPwaInstallStore } from '@/lib/pwa-install';

/** Невидимий: запускає перехоплення `beforeinstallprompt` для всього застосунку (на кожній сторінці). */
export function PwaInstallCapture() {
  console.log('[PwaInstallCapture] component mounted, calling getPwaInstallStore()');
  useEffect(() => {
    getPwaInstallStore();
  }, []);
  return null;
}
