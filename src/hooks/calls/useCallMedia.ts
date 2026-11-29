'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getLocalStream, setAudioEnabled, setSinkId, setVideoEnabled } from '@/lib/calls/media';

export type CallMediaState = {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isSpeakerOn: boolean;
  callType: 'audio' | 'video';
};

export interface UseCallMediaReturn {
  media: CallMediaState;
  startMedia: (callType: 'audio' | 'video') => Promise<void>;
  stopMedia: () => void;
  toggleAudio: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  toggleSpeaker: (audioElement: HTMLAudioElement | null) => Promise<void>;
  setRemoteStream: (stream: MediaStream | null) => void;
}

/**
 * Хук для керування медіа під час WebRTC-дзвінка.
 * Локальна/віддалена стріми,ミュт, гучномовний.
 */
export function useCallMedia(): UseCallMediaReturn {
  const [media, setMedia] = useState<CallMediaState>({
    localStream: null,
    remoteStream: null,
    isAudioEnabled: true,
    isVideoEnabled: false,
    isSpeakerOn: false,
    callType: 'audio',
  });

  const streamRef = useRef<MediaStream | null>(null);

  // Очищення стрімів при розmontуванні
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => {
          track.stop();
        });
        streamRef.current = null;
      }
    };
  }, []);

  const startMedia = useCallback(async (callType: 'audio' | 'video') => {
    try {
      const stream = await getLocalStream({
        audio: true,
        video: callType === 'video',
      });

      streamRef.current = stream;
      setMedia({
        localStream: stream,
        remoteStream: null,
        isAudioEnabled: true,
        isVideoEnabled: callType === 'video',
        isSpeakerOn: false,
        callType,
      });
    } catch (error) {
      console.error('Failed to access media devices', error);
      throw error;
    }
  }, []);

  const stopMedia = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.stop();
      });
      streamRef.current = null;
    }
    setMedia((prev) => ({
      ...prev,
      localStream: null,
      remoteStream: null,
    }));
  }, []);

  const toggleAudio = useCallback(async () => {
    if (!streamRef.current) return;
    const enabled = !media.isAudioEnabled;
    setAudioEnabled(streamRef.current, enabled);
    setMedia((prev) => ({ ...prev, isAudioEnabled: enabled }));
  }, [media.isAudioEnabled]);

  const toggleVideo = useCallback(async () => {
    if (!streamRef.current) return;
    if (media.callType !== 'video') return;
    const enabled = !media.isVideoEnabled;
    setVideoEnabled(streamRef.current, enabled);
    setMedia((prev) => ({ ...prev, isVideoEnabled: enabled }));
  }, [media.callType, media.isVideoEnabled]);

  const toggleSpeaker = useCallback(
    async (audioElement: HTMLAudioElement | null) => {
      if (!(audioElement && 'setSinkId' in audioElement)) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const speakers = devices.filter((d) => d.kind === 'audiooutput');
      const next = media.isSpeakerOn ? speakers[0] : null;
      await setSinkId(audioElement, next?.deviceId || 'default');
      setMedia((prev) => ({ ...prev, isSpeakerOn: !!next }));
    },
    [media.isSpeakerOn],
  );

  const setRemoteStream = useCallback((stream: MediaStream | null) => {
    setMedia((prev) => ({ ...prev, remoteStream: stream }));
  }, []);

  return {
    media,
    startMedia,
    stopMedia,
    toggleAudio,
    toggleVideo,
    toggleSpeaker,
    setRemoteStream,
  };
}
