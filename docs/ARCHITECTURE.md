# Архітектурні принципи Telegraf

## Core Rules

1. **Один файл = одна відповідальність**
   - Компоненти не більше 200 рядків
   - Хуки не більше 150 рядків
   - Сервіси не більше 100 рядків на функцію

2. **Явне краще ніж неявне**
   - Ніяких `export *` — тільки явний експорт
   - Ніяких типів-аліасів для зворотної сумісності
   - Ніяких "utility" файлів-звалищ

3. **Іменування**
   - Файли: kebab-case (`use-messages.ts`, `message-bubble.tsx`)
   - Функції: camelCase (`getMessages`, `sendMessage`)
   - Типи/Інтерфейси: PascalCase (`AppUser`, `MessagePayload`, `CallRow`)
   - Коментарі: тільки ENGLISH, тільки якщо код неочевидний

4. **Структура компонента**
   ```tsx
   // 1. Imports
   // 2. Types/Interfaces (локальні)
   // 3. Sub-components (приватні)
   // 4. Main component
   // 5. Export
   ```

5. **Структура хука**
   ```ts
   // 1. Imports
   // 2. Types
   // 3. Utils (приватні)
   // 4. Hook function
   // 5. Export
   ```

6. **Обробка помилок**
   - Сервіси: `throw`
   - Хуки: `handleError` + `throw`
   - Компоненти: `try/catch` з тостом
   - Жодних `console.warn` в production-коді

---

## Звінки (WebRTC)

### Стек
- **Сигналізація**: Supabase Realtime broadcast через канал `calls:{chatId}` (вже існуючий `realtimeApi.broadcast`)
- **Медіа**: WebRTC `RTCPeerConnection` + `getUserMedia` (аудіо зараз, відео — готове до розширення)
- **Шифрування медіа**: DTLS-SRTP (вбудоване в WebRTC) — сигнал іде через автентифікований WSS (Supabase)
- **Структура дзвінка**: таблиця `calls` (міграція `20261129000000_create_calls_table.sql`), RPC `rpc_create_call` / `rpc_update_call_status`

### Державна машина дзвінка
`idle → calling/ringing → ongoing → ended/missed/declined`

### Файли
| Файл | Відповідальність |
|---|---|
| `supabase/migrations/20261129000000_create_calls_table.sql` | Таблиця `calls`, RLS, RPC-функції |
| `src/services/calls/calls.service.ts` | DB-операції (create/update/get call) |
| `src/services/calls/call-signaling.service.ts` | Broadcast подій сигналізації (offer/answer/ICE/hangup/decline/mute/video-toggle) |
| `src/lib/calls/webrtc.ts` | RTCPeerConnection helpers (offer/answer/ICE/streams) |
| `src/lib/calls/media.ts` | getUserMedia,ミュт, вибір пристроїв |
| `src/hooks/calls/useCall.ts` | Стан-машина дзвінка (idle/calling/ringing/ongoing/ended) |
| `src/hooks/calls/useCallMedia.ts` | Локальна/віддалена стріми,ミュт, гучномовний |
| `src/hooks/calls/useCallSignaling.ts` | Підписка на broadcast-події сигналізації |
| `src/components/calls/CallButton.tsx` | Кнопка ініціації дзвінка з чату |
| `src/components/calls/CallIncoming.tsx` | Екран вхідного дзвінка (Прийняти / Відхилити) |
| `src/components/calls/CallActive.tsx` | Активний екран дзвінка (медіа керування, завершити) |

### Розширення до відео
Всі компоненти та хуки підтримують параметр `type: 'audio' | 'video'`. Для включення відео достатньо передати `type: 'video'` — відео-трек додається через `getUserMedia({ video: true })`, віддалене відео відмальовується у `<video>` елементі. Відокремі UI-плитки для відео додано в `CallActive` (приховані для аудіо-режиму).

### Правила безпеки для дзвінків
- Ніколи не надсилати SDP/ICE-метадані як відкритий текст у чаті при помилці — дзвінок просто не починається, стан зберігається.
- WebRTC-компоненти з хуками мають мати `'use client'`.
- Хуки викликаються лише на верхньому рівні, стан — через React state, не `useRef.current` для UI- даних.
- Не логувати вміст SDP, ключі або медіа-стріми в консоль.
- Зміни в БД — адитивні (create or replace, add column if not exists), без `DROP`.