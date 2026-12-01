'use client';

import { Forward, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSupabaseAuth } from '@/components/auth/AuthProvider';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useChats } from '@/hooks/chat';
import type { FullChat } from '@/types';

/** Вибір чату, куди переслати повідомлення. */
export default function ForwardDialog({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (chat: FullChat, partnerId: string) => void;
}) {
  const { user } = useSupabaseAuth();
  const { data } = useChats();
  const [q, setQ] = useState('');

  const items = useMemo(() => {
    const all = (data?.pages.flat() ?? []).map((chat) => {
      const partner = chat.user_id === user?.id ? chat.recipient : chat.user;
      return { chat, partner };
    });
    const needle = q.trim().toLowerCase();
    return all.filter(
      (x) => x.partner?.id && (!needle || (x.partner.name ?? '').toLowerCase().includes(needle)),
    );
  }, [data, user?.id, q]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm bg-[#121216] border border-white/[0.08] text-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Forward className="h-4 w-4" /> Переслати в…
          </DialogTitle>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-gray-500" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Пошук"
            className="w-full rounded-lg bg-white/5 py-2 pl-8 pr-3 text-sm outline-none placeholder:text-gray-500"
          />
        </div>
        <ul className="max-h-72 space-y-0.5 overflow-y-auto">
          {items.length === 0 && <li className="py-6 text-center text-xs text-gray-500">Чатів немає</li>}
          {items.map(({ chat, partner }) => (
            <li key={chat.id}>
              <button
                type="button"
                onClick={() => onPick(chat, partner!.id)}
                className="w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-white/5"
              >
                {partner?.name || chat.title || 'Користувач Telegraf'}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
