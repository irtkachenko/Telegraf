import type { Database } from './supabase';

export interface UserMetadata {
  name?: string;
  full_name?: string;
  avatar_url?: string;
  picture?: string;
  provider?: string;
}

export interface AppUser {
  id: string;
  email: string;
  email_confirmed_at?: string;
  phone?: string;
  user_metadata: UserMetadata;
  name: string | null;
  image: string | null;
  last_seen: string | null;
  is_online: boolean;
  display_name: string;
}

export interface Attachment {
  id: string;
  type: 'image' | 'video' | 'file';
  url: string;
  is_deleted?: boolean;
  metadata: {
    name: string;
    size: number;
    width?: number;
    height?: number;
    expired?: boolean;
    /** Оригінальний MIME-тип файлу (для E2EE-вкладень) */
    type?: string;
    /** Метадані файлу (ключ + IV + оригінальна назва/тип), загорнуті через
     * Signal-сесії для кожного пристрою: [{ device_id, type, body }] */
    encrypted_metadata?: { key: string; iv: string };
    /** IV для розшифрування метаданих — base64 */
    encrypted_metadata_iv?: string;
  };
  uploading?: boolean;
}

export interface OptimisticAttachment extends Attachment {
  file?: File;
  previewUrl: string;
  uploading?: boolean;
  error?: string;
  progress?: number;
}

export type ChatRow = Database['public']['Tables']['chats']['Row'];

export type Message = Database['public']['Tables']['messages']['Row'] & {
  attachments: Attachment[] | null;
  /** Стан розшифровки (лише на клієнті). */
  e2ee_state?: import('@/lib/crypto/messages').E2EEState;
  /** Вкладення з розшифрованого payload (E2EE). */
  e2eeAttachments?: import('@/lib/crypto/attachments').AttachmentRef[];
  reply_details?: {
    id: string;
    sender: { name?: string | null };
    content: string;
    sender_id?: string;
    attachments?: Attachment[];
  } | null;
  reply_to?: Message;
  sender?: AppUser | null;
  user?: {
    id: string;
    name?: string | null;
    image?: string | null;
  } | null;
  is_optimistic?: boolean;
};

export type FullChat = ChatRow & {
  messages: Message[];
  participants: AppUser[];
  recipient?: AppUser | null;
  user?: AppUser | null;
  user_last_read?: { id: string; created_at: string } | null;
  recipient_last_read?: { id: string; created_at: string } | null;
};

export interface RealtimePayload<T> {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: T;
  old: T;
}

/**
 * Дзвінок (WebRTC). Таблиця calls додано в міграції 20261129000000_create_calls_table.sql.
 * Тип згенерено supabase gen types — синхронізований зі схемою БД.
 */
export type CallRow = Database['public']['Tables']['calls']['Row'];

/** Можливі статуси дзвінка (суворіший тип для UI логіки). */
export type CallStatus =
  | 'initiated'
  | 'ringing'
  | 'ongoing'
  | 'completed'
  | 'missed'
  | 'declined'
  | 'idle'
  | 'ended'
  | 'calling';

/** Можливі типи дзвінка. */
export type CallType = 'audio' | 'video';
