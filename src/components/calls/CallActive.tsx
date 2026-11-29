'use client';

import { Mic, MicOff, Phone, Video, VideoOff, Volume2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { useCall } from '@/hooks/calls';
import { useCallMedia } from '@/hooks/calls/useCallMedia';
import { callSignalingApi } from '@/services/calls';
import { handleError } from '@/shared/lib/error-handler';

interface CallActiveProps {
  callId: string;
  _chatId: string;
  peerId: string;
  peerName: string;
  type: 'audio' | 'video';
  channel: ReturnType<typeof callSignalingApi.createCallsChannel>;
  onEnd: () => void;
}

/**
 * Активний екран дзвінка.
 * Показує стріми, кнопки мут/відео/гучномовний/завершити.
 * Відео-плитка прихована для аудіо-дзвінків — готова до розширення.
 */
export function CallActive({
  callId,
  _chatId,
  peerId,
  peerName,
  type,
  channel,
  onEnd,
}: CallActiveProps) {
  const { user } = useSupabaseAuth();
  const { status, endCall } = useCall(user);
  const { media, startMedia, stopMedia, toggleAudio, toggleVideo, toggleSpeaker } = useCallMedia();

  const isEnded = status === 'ended' || status === 'declined' || status === 'missed';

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
      await endCall();
      stopMedia();
      await callSignalingApi.sendHangup(channel, {
        callId,
        from: user?.id || '',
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

  if (isEnded) return null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-background p-6">
      <div className="max-w-sm w-full bg-card border rounded-xl p-8 shadow-xl text-center">
        <div className="flex justify-center mb-6">
          <div className="w-24 h-24 rounded-full bg-muted flex items-center justify-center overflow-hidden relative border">
            {type === 'video' && media.remoteStream ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-muted-foreground text-sm">
                {peerName}
              </div>
            )}
          </div>
        </div>

        <h2 className="text-lg font-semibold mb-1">
          {type === 'video' ? 'Відеодзвінок' : 'Аудіодзвінок'}
        </h2>
        <p className="text-muted-foreground mb-8">{peerName}</p>

        {/* Керуючі кнопки */}
        <div className="flex gap-4 mb-6">
          <button
            type="button"
            onClick={toggleAudio}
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
              onClick={toggleVideo}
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

          <button
            type="button"
            onClick={() => toggleSpeaker(null)}
            disabled
            className="w-12 h-12 rounded-full flex items-center justify-center transition-colors opacity-50 cursor-not-allowed"
            aria-label="Гучномовний (soon)"
          >
            <Volume2 size={18} strokeWidth={2.5} />
          </button>
        </div>

        <button
          type="button"
          onClick={handleEnd}
          className="w-full py-3 rounded-lg bg-destructive text-white hover:bg-destructive/90 transition-colors font-medium"
        >
          <Phone size={18} strokeWidth={2.5} />
          <span className="ml-2">Завершити</span>
        </button>
      </div>
    </div>
  );
}
