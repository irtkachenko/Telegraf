import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const upload = vi.fn();
const encryptOutgoing = vi.fn();

vi.mock('sonner', () => ({ toast: { error: vi.fn(), dismiss: vi.fn(), success: vi.fn() } }));
vi.mock('browser-image-compression', () => ({ default: vi.fn(async (f: File) => f) }));
vi.mock('@/lib/query-client', () => ({ queryClient: { setQueryData: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      const p = rpc(...args);
      return { abortSignal: () => p };
    },
    storage: { from: () => ({ upload: (...a: unknown[]) => upload(...a) }) },
  },
}));
vi.mock('@/lib/crypto/messages', () => ({
  buildPayload: (text: string, attachments?: unknown[]) => ({ v: 1, text, attachments }),
  encryptOutgoing: (...a: unknown[]) => encryptOutgoing(...a),
}));
vi.mock('@/lib/crypto/attachments', () => ({
  encryptFile: vi.fn(async (f: File) => ({
    blob: new Blob([await f.arrayBuffer()]),
    key: 'k',
    iv: 'iv',
    mime: f.type,
    size: f.size,
  })),
}));

const ctx = { userId: 'me', store: {}, fetchBundle: vi.fn() } as never;

async function load() {
  vi.resetModules();
  return import('../outbox');
}

async function settle(mod: Awaited<ReturnType<typeof load>>, chatId: string) {
  for (let i = 0; i < 200; i++) {
    const rows = mod.getOutboxMessages(chatId);
    if (rows.every((r) => r.send_status !== 'sending')) return rows;
    await vi.advanceTimersByTimeAsync(500);
  }
  throw new Error('not settled');
}

describe('outbox', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rpc.mockReset();
    upload.mockReset();
    encryptOutgoing.mockReset();
    encryptOutgoing.mockResolvedValue({ ciphertext: 'ct', e2ee_type: 1 });
  });

  it('показує повідомлення одразу і шле його один раз', async () => {
    const mod = await load();
    rpc.mockResolvedValue({ data: { id: 'x' }, error: null });
    const id = mod.enqueueEncryptedMessage({ chatId: 'c', recipientId: 'r', ctx, text: 'hi', files: [] });
    expect(mod.getOutboxMessages('c')[0]).toMatchObject({ id, content: 'hi', send_status: 'sending' });
    const rows = await settle(mod, 'c');
    expect(rows[0].send_status).toBe('sent');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_id: id, p_client_id: id, p_ciphertext: 'ct' });
  });

  it('повторює після мережевої помилки з ТИМ САМИМ id і шифротекстом; 23505 = успіх', async () => {
    const mod = await load();
    rpc
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'duplicate key' } });
    const id = mod.enqueueEncryptedMessage({ chatId: 'c', recipientId: 'r', ctx, text: 'hi', files: [] });
    const rows = await settle(mod, 'c');
    expect(rows[0].send_status).toBe('sent');
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls.map((c) => c[1].p_id)).toEqual([id, id]);
    expect(encryptOutgoing).toHaveBeenCalledTimes(1); // ratchet не просувається вдруге
  });

  it('помилка доступу: без автоповторів, бульбашка failed, ручний повтор не перешифровує', async () => {
    const mod = await load();
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Forbidden' } });
    const id = mod.enqueueEncryptedMessage({ chatId: 'c', recipientId: 'r', ctx, text: 'hi', files: [] });
    let rows = await settle(mod, 'c');
    expect(rows[0]).toMatchObject({ send_status: 'failed' });
    expect(rows[0].send_error).toMatch(/доступу/);
    expect(rpc).toHaveBeenCalledTimes(1);

    rpc.mockResolvedValueOnce({ data: { id }, error: null });
    mod.retryOutgoing(id);
    rows = await settle(mod, 'c');
    expect(rows[0].send_status).toBe('sent');
    expect(encryptOutgoing).toHaveBeenCalledTimes(1);
  });

  it('вантажить файл у <chatId>/<userId>/... (вимога RLS) і не перезавантажує при повторі', async () => {
    const mod = await load();
    upload.mockResolvedValue({ error: null });
    encryptOutgoing.mockRejectedValueOnce(new Error('bundle fetch failed'));
    const file = new File(['abc'], 'a.txt', { type: 'text/plain' });
    const id = mod.enqueueEncryptedMessage({ chatId: 'c1', recipientId: 'r', ctx, text: '', files: [file] });
    await settle(mod, 'c1');
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toMatch(/^c1\/me\/[0-9a-f-]{36}$/);

    rpc.mockResolvedValue({ data: { id }, error: null });
    mod.retryOutgoing(id);
    const rows = await settle(mod, 'c1');
    expect(rows[0].send_status).toBe('sent');
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('видалення невдалого прибирає його з черги', async () => {
    const mod = await load();
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'x' } });
    const id = mod.enqueueEncryptedMessage({ chatId: 'c', recipientId: 'r', ctx, text: 'hi', files: [] });
    await settle(mod, 'c');
    mod.discardOutgoing(id);
    expect(mod.getOutboxMessages('c')).toHaveLength(0);
  });
});
