'use client';

import { Mic, MicOff, Phone, Video, VideoOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCallMedia } from '@/hooks/calls/useCallMedia';
import { callSignalingApi } from '@/services/calls';
import { handleError } from '@/shared/lib/error-handler';
import type { CallType } from '@/types';

interface CallActiveProps {
  callId: string;
  _chatId: string;
  peerId: string;
  peerName: string;
  type: CallType;
  channel: ReturnType<typeof callSignalingApi.createCallsChannel>;
  userId: string;
  onEnd: () => void;
  onMute: () => Promise<void>;
  onVideoToggle: () => Promise<void>;
}

/**
 * Активний екран дзвінка.
 * Показує стріми, кнопки мут/відео/завершити.
 * Функції керування отримує як пропси (стан синхронізується з батьківською сторінкою).
 */
export function CallActive({
  callId,
  _chatId,
  peerId,
  peerName,
  type,
  channel,
  userId,
  onEnd,
  onMute,
  onVideoToggle,
}: CallActiveProps) {
  const { media, startMedia, stopMedia } = useCallMedia();

  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  // Встановити віддалений стрім на відео-елемент
  useEffect(() => {
    if (remoteVideoRef.current && media.remoteStream) {
      remoteVideoRef.current.srcObject = media.remoteStream;
    } else if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, [media.remoteStream]);

  const handleEnd = async () => {
    try {
      stopMedia();
      await callSignalingApi.sendHangup(channel, {
        callId,
        from: userId,
        to: peerId,
      });
      onEnd();
    } catch (error) {
      handleError(error, 'CallActive.end');
    }
  };

  // Ініціалізувати медіа при вході на екран
  useEffect(() => {
    startMedia(type);
    return () => {
      stopMedia();
    };
  }, [type, startMedia, stopMedia]);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-background p-6">
      <div className="max-w-sm w-full bg-card border rounded-xl p-8 shadow-xl text-center">
        <div className="flex justify-center mb-6">
          <div className="w-32 h-32 rounded-full bg-muted flex items-center justify-center overflow-hidden relative border border-white/10 shadow-2xl">
            {type === 'video' && media.remoteStream ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <div className="flex flex-col items-center justify-center">
                  <Phone className="w-8 h-8 text-gray-400 mb-2" strokeWidth={2} />
                  <span className="text-muted-foreground text-sm font-medium">{peerName}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <h2 className="text-xl font-semibold text-white mb-1">
          {type === 'video' ? 'Відеодзвінок' : 'Аудіодзвінок'}
        </h2>
        <p className="text-muted-foreground mb-10">{peerName}</p>

        {/* Керуючі кнопки */}
        <div className="flex gap-4 mb-8">
          <button
            type="button"
            onClick={onMute}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
              media.isAudioEnabled
                ? 'bg-muted hover:bg-muted/80'
                : 'bg-destructive text-destructive hover:bg-destructive/90'
            }`}
          >
            {media.isAudioEnabled ? (
              <Mic size={18} strokeWidth={2.5} />
            ) : (
              <MicOff size={18} strokeWidth={2.5} />
            )}
          </button>

          {type === 'video' && (
            <button
              type="button"
              onClick={onVideoToggle}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                media.isVideoEnabled
                  ? 'bg-muted hover:bg-muted/80'
                  : 'bg-destructive text-destructive hover:bg-destructive/90'
              }`}
            >
              {media.isVideoEnabled ? (
                <VideoOff size={18} strokeWidth={2.5} />
              ) : (
                <Video size={18} strokeWidth={2.5} />
              )}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleEnd}
          className="w-full py-4 rounded-xl bg-destructive text-white hover:bg-destructive/90 transition-colors font-medium shadow-lg"
        >
          <Phone size={18} strokeWidth={2.5} />
          <span className="ml-2">Завершити дзвінок</span>
        </button>
      </div>
    </div>
  );
}
