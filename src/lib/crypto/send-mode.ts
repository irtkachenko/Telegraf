export type SendMode = 'async' | 'optimistic' | 'confirm';

/**
 * Resolves the send mode based on message characteristics.
 * For encrypted messages, returns 'confirm' to require explicit confirmation.
 * For regular messages, returns 'optimistic' for immediate UI update.
 */
export function resolveSendMode(message?: { isEncrypted?: boolean; hasAttachments?: boolean }): SendMode {
  if (message?.isEncrypted) {
    return 'confirm';
  }
  if (message?.hasAttachments) {
    return 'optimistic';
  }
  return 'async';
}
