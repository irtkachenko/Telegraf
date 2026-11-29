import { supabase } from '@/lib/supabase/client';
import { handleError } from '@/shared/lib/error-handler';
import { NetworkError } from '@/shared/lib/errors';
import type { CallRow } from '@/types';

export type { CallRow } from '@/types';

/**
 * Сервіс для роботи з дзвінками у базі даних.
 * Усі функції кидають помилки (throw) — обробка на рівні хуків/компонентів.
 */

export const callsApi = {
  /**
   * Створити запис дзвінка (статус initiated).
   */
  createCall: async (payload: { chatId: string; type: 'audio' | 'video' }) => {
    const { data, error } = await supabase.rpc('rpc_create_call', {
      p_chat_id: payload.chatId,
      p_type: payload.type,
    });

    if (error) {
      const networkError = new NetworkError(
        error.message,
        'calls',
        'CALL_CREATE_ERROR',
        error.status || 500,
      );
      handleError(networkError, 'CallsApi.createCall');
      throw networkError;
    }

    return data as CallRow;
  },

  /**
   * Оновити статус дзвінка (ringing/ongoing/completed/missed/declined).
   */
  updateCallStatus: async (payload: {
    callId: string;
    status: 'initiated' | 'ringing' | 'ongoing' | 'completed' | 'missed' | 'declined';
    startedAt?: string | null;
    endedAt?: string | null;
  }) => {
    const { data, error } = await supabase.rpc('rpc_update_call_status', {
      p_call_id: payload.callId,
      p_status: payload.status,
      p_started_at: payload.startedAt ?? null,
      p_ended_at: payload.endedAt ?? null,
    });

    if (error) {
      const networkError = new NetworkError(
        error.message,
        'calls',
        'CALL_STATUS_ERROR',
        error.status || 500,
      );
      handleError(networkError, 'CallsApi.updateCallStatus');
      throw networkError;
    }

    return data as CallRow;
  },

  /**
   * Отримати дзвінок за ID.
   */
  getCall: async (callId: string) => {
    const { data, error } = await supabase.from('calls').select('*').eq('id', callId).single();

    if (error) {
      const networkError = new NetworkError(
        error.message,
        'calls',
        'CALL_GET_ERROR',
        error.status || 404,
      );
      handleError(networkError, 'CallsApi.getCall');
      throw networkError;
    }

    return data as CallRow;
  },

  /** Отримати активні дзвінки для чату (initiated / ringing / ongoing). */
  getActiveCalls: async (chatId: string) => {
    const { data, error } = await supabase
      .from('calls')
      .select('*')
      .eq('chat_id', chatId)
      .in('status', ['initiated', 'ringing', 'ongoing'])
      .order('created_at', { ascending: false });

    if (error) {
      const networkError = new NetworkError(
        error.message,
        'calls',
        'CALL_GET_ACTIVE_ERROR',
        error.status || 500,
      );
      handleError(networkError, 'CallsApi.getActiveCalls');
      throw networkError;
    }

    return data as CallRow[];
  },
};
