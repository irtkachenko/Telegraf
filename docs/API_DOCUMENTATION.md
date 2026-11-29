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

### Calls API (WebRTC)

#### Сервіс `callsApi`
- `createCall({ chatId, type })` - створити запис дзвінка (статус `initiated`). `type: 'audio' | 'video'`.
- `updateCallStatus({ callId, status, startedAt?, endedAt? })` - оновити статус (`ringing`, `ongoing`, `completed`, `missed`, `declined`).
- `getCall(callId)` - отримати дзвінок за ID.

#### RPC-функції
- `rpc_create_call(p_chat_id, p_type)` - створити дзвінок (Security Definer, перевірка участі у чаті).
- `rpc_update_call_status(p_call_id, p_status, p_started_at?, p_ended_at?)` - оновити статус дзвінка.

#### Сервіс сигналізації `callSignalingApi`
Канал: `calls:{chatId}` (Supabase Realtime broadcast). Один канал використовується і ініціатором, і одержувачем.

Події broadcast:
- `call-offer` - SDP офер від ініціатора
- `call-answer` - SDP відповідь одержувача
- `call-ice-candidate` - ICE-кандидат (обмін обов'язковий для встановлення з'єднання через NAT)
- `call-hangup` - завершення дзвінка
- `call-decline` - відхилення вхідного дзвінка
- `call-mute` -ミュт/розミュт мікрофона
- `call-video-toggle` - увімкнути/вимкнути відео

Потік дзвінка (WebRTC):
1. Ініціатор: `getUserMedia` → додати треки до `RTCPeerConnection` → `createOffer` → `setLocalDescription` → відправити `call-offer`.
2. Одержувач: отримати `call-offer` → `setRemoteDescription` (offer) → `getUserMedia` → додати треки → `createAnswer` → `setLocalDescription` → відправити `call-answer`.
3. Ініціатор: отримати `call-answer` → `setRemoteDescription` (answer) → з'єднання встановлюється.
4. Обидві сторони обмінюються `call-ice-candidate` через `addIceCandidate`.

#### Хуки
- `useCall(user, chatId)` - стан-машина дзвінка: `startCall`, `acceptCall(offerSdp?, channel?)`, `declineCall`, `endCall`, `reset`, `clearIncomingCall`, `incomingCall`
- `useCallMedia()` - локальна/віддалена стріми,ミュт, гучномовний, `setRemoteStream`
- `useCallSignaling()` - підписка на події сигналізації каналу `calls:{chatId}`

#### Компоненти
- `CallButton({ chatId, peerId, type? })` - кнопка ініціації дзвінка з чату
- `CallIncoming({ callId, chatId, from, fromName, type, channel, userId, onClose })` - екран вхідного дзвінка (`userId` використовується для realного `from` у `call-decline`)
- `CallActive({ callId, chatId, peerId, peerName, type, channel, userId, onEnd })` - активний екран дзвінка (`userId` використовується для realного `from` у `call-hangup`)

---

## Database Functions

- `update_last_seen()` - оновити last_seen користувача
- `touch_chat_updated_at()` - оновити час чату при новому повідомленні
- `check_action_limit()` - перевірити ліміти дій
- `mark_chat_as_read()` - позначити чат прочитаним
- `rpc_create_call(p_chat_id, p_type)` - створити WebRTC-дзвінок
- `rpc_update_call_status(p_call_id, p_status, p_started_at?, p_ended_at?)` - оновити статус дзвінка

---

## Realtime

### Channels
- `messages:global` - всі повідомлення
- `chat:{id}` - конкретний чат
- `calls:{chatId}` - сигналізація WebRTC-дзвінка (broadcast)
- `presence` - статус користувачів онлайн

### Events
- `postgres_changes` - зміни в базі даних
- `broadcast/typing` - індикатори набору тексту
