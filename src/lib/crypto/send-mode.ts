

export function resolveSendMode(params: {
  e2eeEnabled: boolean;
  ctx: any | null | undefined;
  recipientId: string | null | undefined;
  blocked: boolean;
}): SendMode {
  if (!e2eeEnabled) return 'plain';
  if (!ctx || !recipientId) return 'wait';
  if (blocked) return 'blocked';
  return 'encrypted';
}
