'use client';

import { Phone, Phone as PhoneIcon, Video, X } from 'lucide-react';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { useCall } from '@/hooks/calls';
import { callSignalingApi } from '@/services/calls';
import { handleError } from '@/shared/lib/error-handler';

interface CallIncomingProps {
  callId: string;
  _chatId: string;
  from: string;
  fromName: string;
  type: 'audio' | 'video';
  channel: ReturnType<typeof callSignalingApi.createCallsChannel>;
  onClose: () => void;
}

/**
 * Екран вхідного дзвінка (ákcept / decline).
 * Показується, коли надходить сигнал call-offer від іншого користувача.
 */
export function CallIncoming({
  callId,
  _chatId,
  from,
  fromName,
  type,
  channel,
  onClose,
}: CallIncomingProps) {
  const { user } = useSupabaseAuth();
  const { acceptCall, declineCall, status } = useCall(user);

  const isDeclining = status === 'declined';
  const isEnded = status === 'ended';

  const handleAccept = async () => {
    try {
      await acceptCall();
      onClose();
    } catch (error) {
      handleError(error, 'CallIncoming.accept');
    }
  };

  const handleDecline = async () => {
    try {
      await declineCall();
      await callSignalingApi.sendDecline(channel, {
        callId,
        from: user?.id || '',
        to: from,
      });
      onClose();
    } catch (error) {
      handleError(error, 'CallIncoming.decline');
    }
  };

  if (isDeclining || isEnded) return null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-background p-6">
      <div className="max-w-sm w-full bg-card border rounded-xl p-8 shadow-xl text-center">
        <div className="flex justify-center mb-6">
          {type === 'video' ? (
            <Video className="w-16 h-16 text-destructive" strokeWidth={2.5} />
          ) : (
            <Phone className="w-16 h-16 text-destructive" strokeWidth={2.5} />
          )}
        </div>

        <h2 className="text-lg font-semibold mb-2">
          Вхідний {type === 'video' ? 'відео' : 'аудіо'} дзвінок
        </h2>
        <p className="text-muted-foreground mb-6">{fromName}</p>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={handleDecline}
            className="flex-1 py-3 rounded-lg border border-destructive text-destructive hover:bg-destructive/10 transition-colors"
          >
            <X size={18} strokeWidth={2.5} />
            <span className="ml-2">Відхилити</span>
          </button>
          <button
            type="button"
            onClick={handleAccept}
            className="flex-1 py-3 rounded-lg bg-green-600 text-white hover:bg-green-700 transition-colors"
          >
            <PhoneIcon size={18} strokeWidth={2.5} />
            <span className="ml-2">Прийняти</span>
          </button>
        </div>
      </div>
    </div>
  );
}
