/**
 * Спрощений safety number для звірки ключів (12 груп по 5 цифр).
 * НЕ сумісний з числовим відбитком Signal — лише для порівняння двома користувачами
 * "наживо" або через інший канал.
 */
export async function safetyNumber(
  myUserId: string,
  myIdentityKey: ArrayBuffer,
  theirUserId: string,
  theirIdentityKey: ArrayBuffer,
): Promise<string> {
  const parts = [
    { id: myUserId, key: new Uint8Array(myIdentityKey) },
    { id: theirUserId, key: new Uint8Array(theirIdentityKey) },
  ].sort((a, b) => (a.id < b.id ? -1 : 1)); // однаковий результат у обох сторін

  const enc = new TextEncoder();
  const chunks = parts.flatMap((p) => [enc.encode(p.id), p.key]);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }

  const digest = new DataView(await crypto.subtle.digest('SHA-512', buf));
  const groups: string[] = [];
  for (let i = 0; i < 12; i++) {
    groups.push(String(digest.getUint32(i * 4) % 100000).padStart(5, '0'));
  }
  return groups.join(' ');
}
