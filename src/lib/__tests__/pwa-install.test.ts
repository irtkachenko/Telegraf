import { describe, expect, it, vi } from 'vitest';
import { createPwaInstallStore } from '../pwa-install';

function fakeWindow() {
  const target = new EventTarget();
  return target;
}

function promptEvent(outcome: 'accepted' | 'dismissed') {
  const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  };
  e.prompt = vi.fn().mockResolvedValue(undefined);
  e.userChoice = Promise.resolve({ outcome, platform: 'web' });
  return e;
}

describe('pwa-install store', () => {
  it('ловить подію до будь-якого компонента і дозволяє встановити одним кліком', async () => {
    const w = fakeWindow();
    const store = createPwaInstallStore(w);
    expect(store.getSnapshot().canPrompt).toBe(false);

    const e = promptEvent('accepted');
    w.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(store.getSnapshot().canPrompt).toBe(true);

    await expect(store.prompt()).resolves.toBe('accepted');
    expect(e.prompt).toHaveBeenCalledOnce();
    expect(store.getSnapshot()).toEqual({ canPrompt: false, installed: true });
  });

  it('чекає на подію, якщо вона прийшла трохи пізніше за клік', async () => {
    const w = fakeWindow();
    const store = createPwaInstallStore(w);
    const pending = store.prompt(500);
    setTimeout(() => w.dispatchEvent(promptEvent('accepted')), 20);
    await expect(pending).resolves.toBe('accepted');
  });

  it('повертає unavailable, якщо події так і не було', async () => {
    const store = createPwaInstallStore(fakeWindow());
    await expect(store.prompt(30)).resolves.toBe('unavailable');
  });

  it('dismissed: подію використано, повторно без нової події unavailable', async () => {
    const w = fakeWindow();
    const store = createPwaInstallStore(w);
    w.dispatchEvent(promptEvent('dismissed'));
    await expect(store.prompt()).resolves.toBe('dismissed');
    expect(store.getSnapshot().installed).toBe(false);
    await expect(store.prompt(30)).resolves.toBe('unavailable');
  });

  it('appinstalled позначає встановленим', () => {
    const w = fakeWindow();
    const store = createPwaInstallStore(w);
    w.dispatchEvent(promptEvent('accepted'));
    w.dispatchEvent(new Event('appinstalled'));
    expect(store.getSnapshot()).toEqual({ canPrompt: false, installed: true });
  });
});
