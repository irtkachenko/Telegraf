import { describe, expect, it } from 'vitest';
import { derivePushStatus } from '../push-status';

const base = {
  supported: true,
  permission: 'default',
  hasSubscription: false,
  serverHasEndpoint: null,
} as const;

describe('derivePushStatus', () => {
  it('unsupported / blocked мають пріоритет', () => {
    expect(derivePushStatus({ ...base, supported: false, permission: 'unsupported' })).toBe(
      'unsupported',
    );
    expect(
      derivePushStatus({
        ...base,
        permission: 'denied',
        hasSubscription: true,
        serverHasEndpoint: true,
      }),
    ).toBe('blocked');
  });

  it('off: дозвіл не дано, або дано, але підписки нема', () => {
    expect(derivePushStatus(base)).toBe('off');
    expect(derivePushStatus({ ...base, permission: 'granted' })).toBe('off');
    // підписка без дозволу не рахується
    expect(derivePushStatus({ ...base, hasSubscription: true, serverHasEndpoint: true })).toBe(
      'off',
    );
  });

  it('on лише коли дозвіл + підписка в браузері + підтвердження сервера', () => {
    expect(
      derivePushStatus({
        ...base,
        permission: 'granted',
        hasSubscription: true,
        serverHasEndpoint: true,
      }),
    ).toBe('on');
  });

  it('out_of_sync, якщо сервер не підтвердив або не вдалося перевірити', () => {
    expect(
      derivePushStatus({
        ...base,
        permission: 'granted',
        hasSubscription: true,
        serverHasEndpoint: false,
      }),
    ).toBe('out_of_sync');
    expect(
      derivePushStatus({
        ...base,
        permission: 'granted',
        hasSubscription: true,
        serverHasEndpoint: null,
      }),
    ).toBe('out_of_sync');
  });
});
