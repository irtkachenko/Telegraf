'use client';

import { Phone, Video } from 'lucide-react';
import type { CallType } from '@/types';

interface CallButtonProps {
  chatId: string;
  peerId: string;
  type?: CallType;
  onStartCall: (chatId: string, peerId: string, type?: CallType) => Promise<void>;
  isActive: boolean;
}

/**
 * Кнопка ініціації дзвінка з інтерфейсу чату.
 * Аудіо за замовчуванням, відео — опціонально (розширення в майбутньому).
 */
export function CallButton({
  chatId,
  peerId,
  type = 'audio',
  onStartCall,
  isActive,
}: CallButtonProps) {
  if (!onStartCall) return null;

  const isCalling = isActive;

  const handleStart = async () => {
    await onStartCall(chatId, peerId, type);
  };

  return (
    <button
      type="button"
      onClick={handleStart}
      disabled={isActive || isCalling}
      className={`${
        isActive || isCalling ? 'opacity-50 cursor-not-allowed' : 'hover:bg-accent/50'
      } flex items-center gap-2 px-3 py-1.5 rounded-full text-sm transition-colors`}
      aria-label={type === 'video' ? 'Відеодзвінок' : 'Аудіодзвінок'}
    >
      {type === 'video' ? <Video size={14} strokeWidth={2} /> : <Phone size={14} strokeWidth={2} />}
      <span>{type === 'video' ? 'Відео' : 'Аудіо'}</span>
    </button>
  );
}
