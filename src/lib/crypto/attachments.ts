import { abToB64, b64ToAb } from './encoding';

/** Посилання на вкладення, яке передається ВСЕРЕДИНІ зашифрованого повідомлення. */
export interface AttachmentRef {
  path: string; // шлях у приватному bucket (там лежить лише шифротекст)
  key: string; // base64, AES-256 ключ
  iv: string; // base64, 12 байт
  mime: string;
  size: number;
  name?: string;
  /** Розміри зображення/відео в пікселях: щоб резервувати місце й чат не «стрибав» при завантаженні. */
  w?: number;
  h?: number;
}

export interface EncryptedFile {
  blob: Blob; // це завантажується в Storage
  key: string;
  iv: string;
  mime: string;
  size: number;
}

export async function encryptFile(file: Blob): Promise<EncryptedFile> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = await file.arrayBuffer();
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  const rawKey = await crypto.subtle.exportKey('raw', key);
  return {
    blob: new Blob([ct], { type: 'application/octet-stream' }),
    key: abToB64(rawKey),
    iv: abToB64(iv),
    mime: file.type || 'application/octet-stream',
    size: file.size,
  };
}

/** GCM перевіряє цілісність: підмінений шифротекст кине виняток. */
export async function decryptFile(
  ciphertext: ArrayBuffer,
  ref: Pick<AttachmentRef, 'key' | 'iv' | 'mime'>,
): Promise<Blob> {
  const key = await crypto.subtle.importKey('raw', b64ToAb(ref.key), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(b64ToAb(ref.iv)) },
    key,
    ciphertext,
  );
  return new Blob([plain], { type: ref.mime });
}
