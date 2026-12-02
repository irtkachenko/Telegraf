'use client';

import { Phone, Video } from 'lucide-react';
import { E2EE_ENABLED } from '@/components/auth/E2EEProvider';
import { useCall } from './CallProvider';

/** Кнопка аудіодзвінка в шапці чату. */
export function CallButton({ peerId, peerName }: { peerId: string; peerName: string }) {
  const call = useCall();
  if (!(E2EE_ENABLED && call)) return null;
  const busy = call.state.phase !== 'idle';
  return (
    <>
      <button
        type="button"
        aria-label="Аудіодзвінок"
        title="Аудіодзвінок"
        disabled={busy}
        onClick={() => void call.startCall(peerId, peerName)}
        className="p-1.5 rounded hover:bg-white/10 transition-colors disabled:opacity-40"
      >
        <Phone size={16} className="text-gray-300" />
      </button>
      <button
        type="button"
        aria-label="Відеодзвінок"
        title="Відеодзвінок"
        disabled={busy}
        onClick={() => void call.startCall(peerId, peerName, { audio: true, video: true })}
        className="p-1.5 rounded hover:bg-white/10 transition-colors disabled:opacity-40"
      >
        <Video size={16} className="text-gray-300" />
      </button>
    </>
  );
}
