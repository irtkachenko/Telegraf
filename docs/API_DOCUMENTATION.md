# Telegraf API Documentation

## Server APIs

### `/api/storage/config` (GET)
Отримує конфігурацію сховища - ліміти файлів, дозволені формати, налаштування бакетів

### `/auth/callback` (GET) 
Обробляє OAuth callback після входу в систему

---

## Client Services

### Chat API
- `getChats()` - отримати список чатів користувача
- `createChat()` - створити новий чат
- `deleteChat()` - видалити чат
- `updateChat()` - оновити назву чату

### Messages API  
- `getMessages()` - отримати повідомлення в чаті
- `sendMessage()` - відправити повідомлення
- `editMessage()` - редагувати повідомлення
- `deleteMessage()` - видалити повідомлення

### Contacts API
- `searchUsers()` - пошук користувачів за іменем/email

### Storage API
- `uploadFile()` - завантажити файл
- `getPublicUrl()` - отримати публічне посилання
- `getSignedUrl()` - отримати тимчасове посилання
- `deleteFiles()` - видалити файли

### User API
- `updateLastSeen()` - оновити час останньої активності

### `GET /api/ice-servers` (GET)
ICE-сервери (STUN/TURN) для WebRTC-дзвінків. Потрібна авторизація. Відповідь: `{ iceServers: RTCIceServer[] }`, заголовок `Cache-Control: no-store`. Пріоритет джерел: Cloudflare Realtime TURN (тимчасові облікові дані за `CF_TURN_KEY_ID` / `CF_TURN_API_TOKEN`) → власний TURN (`TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`) → лише STUN. TURN-секрети беруться з серверних змінних середовища і не потрапляють у клієнтський код. TURN необов'язковий — без нього працює лише STUN.

---

## Database Functions

- `update_last_seen()` - оновити last_seen користувача
- `touch_chat_updated_at()` - оновити час чату при новому повідомленні
- `check_action_limit()` - перевірити ліміти дій
- `mark_chat_as_read()` - позначити чат прочитаним

---

## Realtime

### Channels
- `messages:global` - всі повідомлення
- `chat:{id}` - конкретний чат
- `presence` - статус користувачів онлайн

### Events
- `postgres_changes` - зміни в базі даних
- `broadcast/typing` - індикатори набору тексту

## Дзвінки: таблиця `call_signals`

Таблиця для сигналізації WebRTC-дзвінків (міграція `20261129120000_call_signals.sql`). У таблиці лежить лише шифротекст (Signal-сесія): SDP і ключі сервер не бачить.

| Колонка | Тип | Опис |
|---|---|---|
| `id` | uuid | PK, `gen_random_uuid()` |
| `call_id` | uuid | ID дзвінка |
| `from_user` | uuid | відправник (`auth.users`) |
| `to_user` | uuid | одержувач (`auth.users`) |
| `kind` | text | `offer` | `answer` | `reject` | `hangup` | `busy` |
| `ciphertext` | text | зашифрований вміст сигналу |
| `e2ee_type` | smallint | тип шифрування Signal |
| `created_at` | timestamptz | час створення (`now()`) |

- RLS: `select` — лише `from_user` / `to_user`; `insert` — лише від свого імені, між учасниками одного чату; `update`/`delete` — немає.
- Автоочищення: тригер видаляє рядки старші за 1 годину.
- Realtime: `postgres_changes` INSERT на `call_signals` з фільтром `to_user=eq.<id>` доставляє нові сигнали одержувачу (под публикацією `supabase_realtime`).
