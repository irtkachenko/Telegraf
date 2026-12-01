'use client';

import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import { queryClient as globalQueryClient } from '@/lib/query-client';
import { supabase } from '@/lib/supabase/client';

/**
 * Реакції на повідомлення (як у Telegram: одна реакція від людини на повідомлення).
 * Емодзі зберігаються на сервері відкрито; текст повідомлень лишається зашифрованим.
 */

export const QUICK_REACTIONS = ['👍', '❤️', '🔥', '😂', '😮', '😢', '🙏'] as const;

export interface ReactionRow {
  message_id: string;
  user_id: string;
  emoji: string | null;
}

export interface ReactionGroup {
  emoji: string;
  count: number;
  mine: boolean;
}

const reactionsKey = (chatId: string) => ['reactions', chatId] as const;

function applyRow(qc: QueryClient, chatId: string, row: ReactionRow) {
  qc.setQueryData<ReactionRow[]>(reactionsKey(chatId), (old = []) => {
    const rest = old.filter((r) => !(r.message_id === row.message_id && r.user_id === row.user_id));
    return row.emoji ? [...rest, row] : rest;
  });
}

/** Групує реакції по повідомленнях: найпопулярніші першими. */
export function groupReactions(
  rows: ReactionRow[],
  userId: string | undefined,
): Map<string, ReactionGroup[]> {
  const byMessage = new Map<string, Map<string, ReactionGroup>>();
  for (const r of rows) {
    if (!r.emoji) continue;
    let groups = byMessage.get(r.message_id);
    if (!groups) {
      groups = new Map();
      byMessage.set(r.message_id, groups);
    }
    const g = groups.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    g.count++;
    if (r.user_id === userId) g.mine = true;
    groups.set(r.emoji, g);
  }
  const out = new Map<string, ReactionGroup[]>();
  for (const [id, groups] of byMessage) {
    out.set(
      id,
      [...groups.values()].sort((a, b) => b.count - a.count),
    );
  }
  return out;
}

export function useReactions(chatId: string, userId: string | undefined) {
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: reactionsKey(chatId),
    queryFn: async (): Promise<ReactionRow[]> => {
      const { data, error } = await supabase
        .from('message_reactions')
        .select('message_id,user_id,emoji')
        .eq('chat_id', chatId)
        .not('emoji', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(3000);
      // Міграцію ще не накочено або немає мережі: чат працює й без реакцій.
      if (error) return [];
      return data ?? [];
    },
    enabled: !!chatId && !!userId,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!chatId || !userId) return;
    const channel = supabase
      .channel(`reactions:${chatId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'message_reactions',
          filter: `chat_id=eq.${chatId}`,
        },
        (payload: { new: unknown }) => {
          const row = payload.new as Partial<ReactionRow> | null;
          if (!row?.message_id || !row.user_id) return;
          applyRow(qc, chatId, {
            message_id: row.message_id,
            user_id: row.user_id,
            emoji: row.emoji ?? null,
          });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [chatId, userId, qc]);

  return useMemo(() => groupReactions(data ?? [], userId), [data, userId]);
}

/** Поставити/змінити/зняти реакцію. Інтерфейс оновлюється одразу, сервер підтверджує. */
export async function toggleReaction(
  chatId: string,
  messageId: string,
  userId: string,
  emoji: string,
) {
  const qc = globalQueryClient;
  const rows = qc.getQueryData<ReactionRow[]>(reactionsKey(chatId)) ?? [];
  const current =
    rows.find((r) => r.message_id === messageId && r.user_id === userId)?.emoji ?? null;
  const optimistic = current === emoji ? null : emoji;
  applyRow(qc, chatId, { message_id: messageId, user_id: userId, emoji: optimistic });

  const { data, error } = await supabase.rpc('rpc_toggle_reaction', {
    p_message_id: messageId,
    p_emoji: emoji,
  });
  if (error) {
    applyRow(qc, chatId, { message_id: messageId, user_id: userId, emoji: current });
    // PGRST202 / 42883: функції ще немає на сервері, тобто міграцію реакцій не накочено.
    const missing = error.code === 'PGRST202' || error.code === '42883';
    toast.error(
      missing
        ? 'Реакції ще не ввімкнені на сервері (треба накотити міграцію)'
        : 'Не вдалося поставити реакцію',
      { id: 'reaction-error', description: missing ? undefined : error.message },
    );
    return;
  }
  applyRow(qc, chatId, { message_id: messageId, user_id: userId, emoji: data ?? null });
}
