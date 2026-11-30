# Модель безпеки Telegraf

## Шифрування (E2EE, Signal-подібне)

- Реалізація в `src/lib/crypto/` (X3DH + Double Ratchet, `@privacyresearch/libsignal-protocol-typescript`).
- **Що шифрується:** текст повідомлень, вкладення (AES-256-GCM на пристрої перед завантаженням) і сигнали дзвінків (WebRTC SDP/ICE/media через Signal-сесію). Покидає пристрій лише шифротекст.
- **Що бачить сервер:** метадані (хто з ким і коли), шифротекст, підписки на Web Push. Сервер не бачить текст повідомлень і приватні ключі.
- `fetch_prekey_bundle` (Signal-бандл для створення сесії) доступний лише для співрозмовників зі спільного чату, з rate limit.
- Розшифровка повідомлення відбувається один раз (ratchet), результат — в локальному кеші IndexedDB (`plain-cache.ts`); послідовно за `created_at` під `withCryptoLock`.

## RLS та дані користувачів

- `e2ee_identity`: `SELECT` лише для власного рядка (`user_id = auth.uid()`) або співрозмовника зі спільного чату. Раніше політика була `using (true)` (будь-хто міг перелічити ключі всіх користувачів) — виправлено міграцією `20261130120000_security_hardening_2.sql`.
- Нові таблиці: RLS обов'язково, політики побудовані на `auth.uid()`, без `using (true)` для даних користувачів.
- `call_signals`: RLS, `insert` лише від свого імені між учасниками одного чату, автоочищення рядків старших за 1 годину, `update`/`delete` немає.

## Push-сповіщення

- Єдиний серверний шлях: `POST /api/push/notify` (Database Webhook `messages.INSERT` + заголовок `x-webhook-secret`, перевірка `timingSafeEqual`). Edge Function `send-push-notification` застаріла.
- Пуш не містить текст повідомлення — лише відправника і `count` непрочитаних.
- Endpoint перевіряється білого списку push-сервісів (`isAllowedPushEndpoint`, лише `https`) — захист від SSRF. Мертві підписки (404/410) видаляються.

## Сховище вкладень (`attachments`)

- При E2EE у бакет кладуться лише зашифровані blob (`application/octet-stream`); сервер не бачить справжній тип файлу.
- `allowed_mime_types` знято з бакета (міграція #2); обмеження лише за розміром (`useStorageLimits`), права доступу — RLS/політики сховища.
- Клієнт не фільтрує вибір файлів за типами при E2EE (порожній `accept`).

## Заголовки та CSP (`next.config.ts`)

- `/sw.js` віддається з `Cache-Control: no-cache, no-store, must-revalidate`; service worker лише для Web Push (без `fetch`-обробника, без Cache Storage).
- `Permissions-Policy` дозволяє `microphone=(self)` (для відео ще й `camera=(self)`).

## Видалені застарілі RPC (міграція `20261130120000_security_hardening_2.sql`)

- `rpc_send_encrypted_message`, `rpc_get_public_key`, `rpc_upsert_public_key` — застарілі RPC старого (Web Crypto) E2EE видалені як зайва поверхня атаки.

## Відомі відкриті ризики

- Таблиця `messages` дозволяє пряму вставку/оновлення власних рядків повз RPC (політики "Users can send messages" / "Users can edit own messages").
- Ключ `service_role` має бути змінений після витоку.
- Підписний prekey не ротується.
- Немає LICENSE — залежність `@privacyresearch/libsignal-protocol-typescript` поширюється під GPL-3.0.
