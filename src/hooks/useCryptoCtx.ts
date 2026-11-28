import { useSupabaseAuth } from '@/components/auth/auth-context';
import { useMemo } from 'react';
import { isSignalEncryptedMessage } from '@/services/crypto';
import { decryptMessageContentForDevice } from '@/services';
import { getCurrentDevice } from '@/lib/device';
import type { Message } from '@/types';

/**
 * Hook that provides crypto context for message decryption.
 * Returns decryption function and status info.
 */
export function useCryptoCtx() {
  const { user } = useSupabaseAuth();

  const decryptRow = useMemo(() => {
    return async (message: Message): Promise<string> => {
      if (!user?.id) return '';
      
      try {
        const device = await getCurrentDevice(user.id);
        if (!device) return '';
        
        const text = await decryptMessageContentForDevice({
          userId: user.id,
          myDeviceId: device.deviceId,
          chatId: message.chat_id || '',
          message,
        });
        
        return text || '';
      } catch {
        return '';
      }
    };
  }, [user?.id]);

  const isEncrypted = useMemo(() => {
    return false;
  }, []);

  return { decryptRow, isEncrypted };
}
