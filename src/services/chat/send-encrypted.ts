import type { SupabaseClient } from '@supabase/supabase-js';
import type { AttachmentRef } from '@/lib/crypto/attachments';
import {
  buildPayload,
  type CryptoCtx,
  encryptOutgoing,
  type MessageRow,
} from '@/lib/crypto/messages';

/**
 * ADAPT: замість наявної мутації відправки використовуємо цю функцію.
 * Шифруємо повідомлення на клієнті, і в БД пишемо лише шифротекст
 * (content = null, is_encrypted = true). id генеруємо на клієнті, щоб кеш
 * plaintext був готовий ДО того, як realtime поверне власне повідомлення.
 */
export async function sendEncryptedMessage(
  sb: SupabaseClient,
  ctx: CryptoCtx,
  args: { chatId: string; recipientId: string; text: string; attachments?: AttachmentRef[] },
): Promise<MessageRow> {
  const id = crypto.randomUUID();
  const enc = await encryptOutgoing(
    ctx,
    args.recipientId,
    id,
    buildPayload(args.text, args.attachments),
  );

  const { data, error } = await sb.rpc('rpc_send_message', {
    p_chat_id: args.chatId,
    p_id: id,
    p_content: null,
    p_reply_to_id: null,
    p_attachments: [],
    p_client_id: id,
    p_is_encrypted: true,
    p_ciphertext: enc.ciphertext,
    p_e2ee_type: enc.e2ee_type,
  });
  if (error) throw error; // ratchet уже просунувся: безпечно, одержувач пропустить ключ
  return data as MessageRow;
}
