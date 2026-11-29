'use client';

import { Phone, Video } from 'lucide-react';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { useCall } from '@/hooks/calls';

interface CallButtonProps {
  chatId: string;
  peerId: string;
  type?: 'audio' | 'video';
}

/**
 * Кнопка ініціації дзвінка з інтерфейсу чату.
 * Аудіо за замовчуванням, відео — опціонально (розширення в майбутньому).
 */
export function CallButton({ chatId, peerId, type = 'audio' }: CallButtonProps) {
  const { user } = useSupabaseAuth();
  const { startCall, status, isActive } = useCall(user);

  const isCalling = status === 'calling';

  if (!user) return null;

  const handleStart = async () => {
    await startCall(chatId, peerId, type);
  };

  return (
    <button
      type="button"
      onClick={handleStart}
      disabled={isActive || isCalling}
      className={`${
        isActive || isCalling ? 'opacity-50 cursor-not-allowed' : 'hover:bg-accent/50'
      } flex items-center gap-2 px-3 py-1.5 rounded-full text-sm transition-colors`}
      aria-label={type === 'video' ? 'Видеодзвінок' : 'Аудіодзвінок'}
    >
      {type === 'video' ? <Video size={14} strokeWidth={2} /> : <Phone size={14} strokeWidth={2} />}
      <span>{type === 'video' ? 'Відео' : 'Аудіо'}</span>
    </button>
  );
}
