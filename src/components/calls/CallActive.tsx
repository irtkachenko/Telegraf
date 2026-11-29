'use client';

import { Mic, MicOff, Phone, Video, VideoOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { handleError } from '@/shared/lib/error-handler';
import type { CallType } from '@/types';
import type { RealtimeChannel } from '@supabase/supabase-js';

interface CallActiveProps {
  callId: string;
  _chatId: string;
  peerId: string;
  peerName: string;
  type: CallType;
  channel: RealtimeChannel;
  userId: string;
  remoteStream: MediaStream | null;
  toggleAudio: () => void;
  onVideoToggle: () => Promise<void>;
  onEnd: () => void;
  remoteAudioMuted?: boolean;
  remoteVideoEnabled?: boolean;
}

/**
 * Активний екран дзвінка.
 * Показує стріми, кнопки мут/відео/завершити.
 * Медіа-стріми та функції керування отримує як пропси з батьківської сторінки.
 */
export function CallActive({
  callId,
  _chatId,
  peerId,
  peerName,
  type,
  channel,
  userId,
  remoteStream,
  toggleAudio,
  onVideoToggle,
  onEnd,
  remoteAudioMuted = false,
  remoteVideoEnabled = true,
}: CallActiveProps) {
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  // Встановити віддалений стрім на відео-елемент
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    } else if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, [remoteStream]);

  const handleEnd = async () => {
    try {
      onEnd();
    } catch (error) {
      handleError(error, 'CallActive.end');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-background p-6">
      <div className="max-w-sm w-full bg-card border rounded-xl p-8 shadow-xl text-center">
        <div className="flex justify-center mb-6">
          <div className="w-32 h-32 rounded-full bg-muted flex items-center justify-center overflow-hidden relative border border-white/10 shadow-2xl">
            {type === 'video' && remoteStream ? (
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
        <div className="flex gap-4 justify-center mb-6">
          <span className={`text-xs flex items-center gap-1 ${remoteAudioMuted ? 'text-destructive' : 'text-muted-foreground'}`}>
            <Mic size={14} strokeWidth={2} />
            {remoteAudioMuted ? 'Мути́в' : 'Аудіо'}
          </span>
          {type === 'video' && (
            <span className={`text-xs flex items-center gap-1 ${remoteVideoEnabled ? 'text-muted-foreground' : 'text-destructive'}`}>
              <Video size={14} strokeWidth={2} />
              {remoteVideoEnabled ? 'Відео' : 'Відео вимкнено'}
            </span>
          )}
        </div>

        {/* Керуючі кнопки */}
        <div className="flex gap-4 mb-8">
          <button
            type="button"
            onClick={toggleAudio}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
              'bg-muted hover:bg-muted/80'
            }`}
          >
            <Mic size={18} strokeWidth={2.5} />
          </button>

          {type === 'video' && (
            <button
              type="button"
              onClick={onVideoToggle}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                'bg-muted hover:bg-muted/80'
              }`}
            >
              <Video size={18} strokeWidth={2.5} />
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
