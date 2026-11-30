'use client';

import { useEffect } from 'react';
import { getPwaInstallStore } from '@/lib/pwa-install';

/** Невидимий: запускає перехоплення `beforeinstallprompt` для всього застосунку (на кожній сторінці). */
export function PwaInstallCapture() {
  useEffect(() => {
    getPwaInstallStore();
  }, []);
  return null;
}
