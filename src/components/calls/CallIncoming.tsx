'use client';

import { Phone, Phone as PhoneIcon, Video, X } from 'lucide-react';
import { callSignalingApi } from '@/services/calls';
import { handleError } from '@/shared/lib/error-handler';
import type { CallType } from '@/types';

interface CallIncomingProps {
  callId: string;
  _chatId: string;
  from: string;
  fromName: string;
  type: CallType;
  channel: ReturnType<typeof callSignalingApi.createCallsChannel>;
  userId: string;
  onAccept: () => Promise<void>;
  onDecline: () => Promise<void>;
  onClose: () => void;
}

/**
 * Екран вхідного дзвінка (ákcept / decline).
 * Отримує функції керування як пропси (стан синхронізується з батьківською сторінкою).
 */
export function CallIncoming({
  callId,
  _chatId,
  from,
  fromName,
  type,
  channel,
  userId,
  onAccept,
  onDecline,
  onClose,
}: CallIncomingProps) {
  const handleAccept = async () => {
    try {
      await onAccept();
      onClose();
    } catch (error) {
      handleError(error, 'CallIncoming.accept');
    }
  };

  const handleDecline = async () => {
    try {
      await onDecline();
      await callSignalingApi.sendDecline(channel, {
        callId,
        from: userId,
        to: from,
      });
      onClose();
    } catch (error) {
      handleError(error, 'CallIncoming.decline');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-background p-6">
      <div className="max-w-sm w-full bg-card border rounded-xl p-8 shadow-xl text-center">
        <div className="flex justify-center mb-6">
          <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center text-destructive border border-white/10">
            {type === 'video' ? (
              <Video className="w-10 h-10" strokeWidth={2.5} />
            ) : (
              <Phone className="w-10 h-10" strokeWidth={2.5} />
            )}
          </div>
        </div>

        <h2 className="text-xl font-semibold text-white mb-1">Вхідний дзвінок</h2>
        <p className="text-muted-foreground mb-8">{fromName}</p>

        <div className="flex gap-4">
          <button
            type="button"
            onClick={handleDecline}
            className="flex-1 py-4 rounded-xl border border-destructive text-destructive hover:bg-destructive/10 transition-colors font-medium"
          >
            <X size={20} strokeWidth={2.5} />
            <span className="ml-2">Відхилити</span>
          </button>
          <button
            type="button"
            onClick={handleAccept}
            className="flex-1 py-4 rounded-xl bg-green-600 text-white hover:bg-green-700 transition-colors font-medium shadow-lg shadow-green-900/20"
          >
            <PhoneIcon size={20} strokeWidth={2.5} />
            <span className="ml-2">Прийняти</span>
          </button>
        </div>
      </div>
    </div>
  );
}
