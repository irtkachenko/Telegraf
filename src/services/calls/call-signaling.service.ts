import type { RealtimeChannel, RealtimeChannelSendResponse } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase/client';
import type {
  CallAnswerInput,
  CallDeclineInput,
  CallHangupInput,
  CallIceCandidateInput,
  CallMuteInput,
  CallOfferInput,
  CallSignalingEvent,
  CallVideoToggleInput,
} from '@/lib/validations/calls';
import { realtimeApi } from '@/services/realtime';
import { handleError } from '@/shared/lib/error-handler';
import { NetworkError } from '@/shared/lib/errors';

/**
 * Сервіс сигналізації WebRTC-звінків через Supabase Realtime broadcast.
 * Канал: calls:{chatId}
 * Події: call-offer, call-answer, call-ice-candidate, call-hangup,
 *        call-decline, call-mute, call-video-toggle
 */

export const callSignalingApi = {
  /**
   * Створити канал сигналізації для чату.
   */
  createCallsChannel: (chatId: string): RealtimeChannel => {
    return supabase.channel(`calls:${chatId}`, {
      config: { broadcast: { self: false } },
    });
  },

  /**
   * Відправити SDP офер iniciatoren dzvinka.
   */
  sendOffer: async (
    channel: RealtimeChannel,
    payload: CallOfferInput,
  ): Promise<RealtimeChannelSendResponse> => {
    try {
      return await realtimeApi.broadcast(channel, 'call-offer', payload);
    } catch (error) {
      handleError(
        new NetworkError(
          error instanceof Error ? error.message : String(error),
          'calls',
          'CALL_SIGNAL_OFFER_ERROR',
          500,
        ),
        'CallSignalingApi.sendOffer',
      );
      throw error;
    }
  },

  /**
   * Відправити SDP відповідь.
   */
  sendAnswer: async (
    channel: RealtimeChannel,
    payload: CallAnswerInput,
  ): Promise<RealtimeChannelSendResponse> => {
    try {
      return await realtimeApi.broadcast(channel, 'call-answer', payload);
    } catch (error) {
      handleError(
        new NetworkError(
          error instanceof Error ? error.message : String(error),
          'calls',
          'CALL_SIGNAL_ANSWER_ERROR',
          500,
        ),
        'CallSignalingApi.sendAnswer',
      );
      throw error;
    }
  },

  /**
   * Відправити ICE-кандидата.
   */
  sendIceCandidate: async (
    channel: RealtimeChannel,
    payload: CallIceCandidateInput,
  ): Promise<RealtimeChannelSendResponse> => {
    try {
      return await realtimeApi.broadcast(channel, 'call-ice-candidate', payload);
    } catch (error) {
      handleError(
        new NetworkError(
          error instanceof Error ? error.message : String(error),
          'calls',
          'CALL_SIGNAL_ICE_ERROR',
          500,
        ),
        'CallSignalingApi.sendIceCandidate',
      );
      throw error;
    }
  },

  /**
   * Повідомити про завершення дзвінка.
   */
  sendHangup: async (
    channel: RealtimeChannel,
    payload: CallHangupInput,
  ): Promise<RealtimeChannelSendResponse> => {
    try {
      return await realtimeApi.broadcast(channel, 'call-hangup', payload);
    } catch (error) {
      handleError(
        new NetworkError(
          error instanceof Error ? error.message : String(error),
          'calls',
          'CALL_SIGNAL_HANGUP_ERROR',
          500,
        ),
        'CallSignalingApi.sendHangup',
      );
      throw error;
    }
  },

  /**
   * Відхилити вхідний дзвінок.
   */
  sendDecline: async (
    channel: RealtimeChannel,
    payload: CallDeclineInput,
  ): Promise<RealtimeChannelSendResponse> => {
    try {
      return await realtimeApi.broadcast(channel, 'call-decline', payload);
    } catch (error) {
      handleError(
        new NetworkError(
          error instanceof Error ? error.message : String(error),
          'calls',
          'CALL_SIGNAL_DECLINE_ERROR',
          500,
        ),
        'CallSignalingApi.sendDecline',
      );
      throw error;
    }
  },

  /**
   * Перемкнутиミュт мікрофона.
   */
  sendMute: async (
    channel: RealtimeChannel,
    payload: CallMuteInput,
  ): Promise<RealtimeChannelSendResponse> => {
    try {
      return await realtimeApi.broadcast(channel, 'call-mute', payload);
    } catch (error) {
      handleError(
        new NetworkError(
          error instanceof Error ? error.message : String(error),
          'calls',
          'CALL_SIGNAL_MUTE_ERROR',
          500,
        ),
        'CallSignalingApi.sendMute',
      );
      throw error;
    }
  },

  /**
   * Перемкнути відео (включити/виключити камеру).
   */
  sendVideoToggle: async (
    channel: RealtimeChannel,
    payload: CallVideoToggleInput,
  ): Promise<RealtimeChannelSendResponse> => {
    try {
      return await realtimeApi.broadcast(channel, 'call-video-toggle', payload);
    } catch (error) {
      handleError(
        new NetworkError(
          error instanceof Error ? error.message : String(error),
          'calls',
          'CALL_SIGNAL_VIDEO_ERROR',
          500,
        ),
        'CallSignalingApi.sendVideoToggle',
      );
      throw error;
    }
  },

  /**
   * Підписатися на події сигналізації.
   */
  onSignalingEvent: (
    channel: RealtimeChannel,
    event: CallSignalingEvent,
    callback: (payload: Record<string, unknown>) => void,
  ) => {
    return channel.on('broadcast', { event }, callback);
  },

  /**
   * Активувати канал.
   */
  subscribe: (channel: RealtimeChannel) => {
    return realtimeApi.subscribe(channel);
  },

  /**
   * Відписатися від каналу.
   */
  unsubscribe: (channel: RealtimeChannel) => {
    return realtimeApi.unsubscribe(channel);
  },
};
