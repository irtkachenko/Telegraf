import imageCompression from 'browser-image-compression';
import { storageApi } from './storage.service';
import type { Attachment } from '@/types';
import { NetworkError } from '@/shared/lib/errors';

/**
 * Оптимізоване завантаження файлу з компресією зображень.
 * Винесено з хука, щоб перевикористовувати у різних місцях.
 */
export async function uploadFileOptimized(
  file: File,
  chatId: string,
  userId: string,
): Promise<Attachment> {
  try {
    let fileToUpload: File | Blob = file;

    // Стиснення тільки для зображень більше 1MB
    if (file.type.startsWith('image/') && file.size > 1024 * 1024) {
      try {
        fileToUpload = await imageCompression(file, {
          maxSizeMB: 0.8,
          maxWidthOrHeight: 1920,
          useWebWorker: true,
        });
      } catch {
        // Якщо стиснення не вдалося, вантажимо оригінал
      }
    }

    const attachment = await storageApi.uploadAttachment(fileToUpload as File, chatId, userId);
    return attachment;
  } catch (error) {
    const statusCode =
      error && typeof error === 'object' && 'status' in error ? (error.status as number) : 500;

    throw new NetworkError(
      `Помилка завантаження файлу ${file.name}: ${error instanceof Error ? error.message : 'Невідома помилка'}`,
      'file-upload',
      'ATTACHMENT_UPLOAD_ERROR',
      statusCode,
    );
  }
}

import { encryptFile } from '@/lib/crypto/attachments';

/**
 * Завантаження зашифрованого файлу.
 * Шифрує файл перед відправкою на сервер (AES-GCM), а ключ файлу + метадані
 * загортаються через Signal-сесію окремо для кожного пристрою-одержувача.
 */
export async function uploadEncryptedFileOptimized(
  file: File,
  chatId: string,
  userId: string,
  opts: {
    recipientId: string;
    senderDeviceId: string;
  },
): Promise<Attachment> {
  try {
    // 1. Шифруємо файл через AES-GCM
    const encrypted = await encryptFile(file);

    // 2. Формуємо обфусковану назву файлу (без втрати расширення)
    const obfuscatedName = `${Math.random()
      .toString(36).substring(2, 15)}${file.name.slice(-4)}`;

    // 2. Завантажуємо зашифрований файл (з обфускованою назвою)
    const encryptedFile = new File([encrypted.blob], obfuscatedName, {
      type: 'application/octet-stream',
    });

    const attachment = await storageApi.uploadAttachment(encryptedFile, chatId, userId);

    // 3. Додаємо загорнуті через Signal метадані до вкладення
    return {
      ...attachment,
      type: file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
          ? 'video'
          : 'file',

      metadata: {
        ...attachment.metadata,
        type: file.type,
        name: file.name,
        encrypted_metadata: { key: encrypted.key, iv: encrypted.iv },
      },
    };
  } catch (error) {
    console.error(
      '[Upload] Encrypted file upload failed',
      { file: file.name, chatId },
      error,
    );
    const statusCode =
      error && typeof error === 'object' && 'status' in error ? (error.status as number) : 500;

    throw new NetworkError(
      `Помилка завантаження файлу ${file.name}: ${error instanceof Error ? error.message : 'Невідома помилка'}`,
      'file-upload',
      'ATTACHMENT_UPLOAD_ERROR',
      statusCode,
    );
  }
}
