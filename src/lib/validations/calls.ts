import { z } from 'zod';

/**
 * Validation schemas for call-related operations.
 * Single source of truth for all call validation logic.
 */

// Call creation schema
export const createCallSchema = z.object({
  chatId: z.string().uuid('Chat ID must be a valid UUID'),
  type: z.enum(['audio', 'video']).default('audio'),
});

// Call status update schema
export const updateCallStatusSchema = z.object({
  callId: z.string().uuid('Call ID must be a valid UUID'),
  status: z.enum(['initiated', 'ringing', 'ongoing', 'completed', 'missed', 'declined']),
  startedAt: z.string().datetime().optional().nullable(),
  endedAt: z.string().datetime().optional().nullable(),
});

// Signaling event schemas (broadcast over Supabase Realtime)
export const callOfferSchema = z.object({
  callId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
  sdp: z.string(),
  type: z.enum(['audio', 'video']).default('audio'),
});

// Ensure callId is part of the offer payload type
export type CallOfferWithIdInput = z.infer<typeof callOfferSchema> & {
  callId: string;
};

export const callAnswerSchema = z.object({
  callId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
  sdp: z.string(),
});

export const callIceCandidateSchema = z.object({
  callId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
  candidate: z.string(),
  sdpMid: z.string().nullable(),
  sdpMLineIndex: z.number().nullable(),
});

export const callHangupSchema = z.object({
  callId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
});

export const callDeclineSchema = z.object({
  callId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
});

export const callMuteSchema = z.object({
  callId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
  muted: z.boolean(),
});

export const callVideoToggleSchema = z.object({
  callId: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
  videoEnabled: z.boolean(),
});

// Type exports
export type CreateCallInput = z.infer<typeof createCallSchema>;
export type UpdateCallStatusInput = z.infer<typeof updateCallStatusSchema>;
export type CallOfferInput = z.infer<typeof callOfferSchema>;
export type CallAnswerInput = z.infer<typeof callAnswerSchema>;
export type CallIceCandidateInput = z.infer<typeof callIceCandidateSchema>;
export type CallHangupInput = z.infer<typeof callHangupSchema>;
export type CallDeclineInput = z.infer<typeof callDeclineSchema>;
export type CallMuteInput = z.infer<typeof callMuteSchema>;
export type CallVideoToggleInput = z.infer<typeof callVideoToggleSchema>;

// Signaling event types
export type CallSignalingEvent =
  | 'call-offer'
  | 'call-answer'
  | 'call-ice-candidate'
  | 'call-hangup'
  | 'call-decline'
  | 'call-mute'
  | 'call-video-toggle';
