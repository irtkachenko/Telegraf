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

## Push-сповіщення

### `GET /api/push/subscribe?endpoint=`

Авторизований користувач (cookie-сесія). Повертає `{ subscribed, matchedEndpoint }`. Якщо `endpoint` не передано — чи є у користувача хоча б одна підписка (`matchedEndpoint` такий же). Якщо передано конкретний `endpoint` — чи збережений цей пристрій.

### `POST /api/push/subscribe`

Зберігає підписку цього пристрою. Тіло може бути `{ subscription: PushSubscription }` або «голий» результат `PushSubscription.toJSON()` — обидва розпізнаються `parseSubscriptionBody` з `src/lib/push-endpoint.ts`. Валідація: endpoint має бути у білого списку push-сервісів браузерів (лише `https`), ключі `p256dh`/`auth` обов'язкові. Зберігає delete-then-insert по `(user_id, endpoint)`, тому працює незалежно від розгорнутих унікальних індексів.

### `DELETE /api/push/subscribe?endpoint=`

Видаляє підписку цього пристрою цього користувача. `endpoint` обов'язковий і перевіряється `isAllowedPushEndpoint` (захист від SSRF). Виклик без `endpoint` повертає 400 — раніше такий виклик видаляв підписки всіх пристроїв користувача.

### `POST /api/push/notify`

Database Webhook от Supabase (таблиця `messages`, подія `INSERT`). Авторизація: заголовок `x-webhook-secret` має дорівнювати `PUSH_WEBHOOK_SECRET` (перевірка `timingSafeEqual`). Обробляє лише `INSERT` у `messages`: визначає отримувача (інший учасник 1:1 чату), відправника (ім'я/аватар), підписки отримувача, рахує непрочитані повідомлення у чаті і надсилає web-push (VAPID) на всі підписки отримувача.

Payload пуша: `{ type: 'new_message', chatId, messageId, senderName, senderAvatar, body: 'Нове повідомлення', count, url: '/chat/<chatId>' }`. **Тексту повідомлення немає** (E2EE шифротекст не відправляється через push-сервіси; лише хто написав і скільки непрочитаних).

Edge Function `send-push-notification` застаріла — єдиний актуальний шлях: `/api/push/notify`; нових змін у Edge Function не вносити.
