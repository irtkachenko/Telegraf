# Правила роботи агента в цьому репозиторії (Telegraf)

Прочитай цей файл повністю на початку кожної сесії. Ці правила важливіші за твої звички.

## 0. Золоті правила
1. Роби РІВНО те, що просять. Жодних «заодно покращив», рефакторингу, форматування чужих файлів, зміни залежностей чи конфігів без прямого завдання.
2. Якщо в завданні є готовий код, вставляй його ДОСЛІВНО. Не форматуй, не «виправляй» і не переписуй його по-своєму.
3. Не вигадуй. Якщо чогось не знаєш або не вийшло, скажи про це. Не вдавай, що зробив.
4. Не вийшло за ДВІ спроби: зупинись і покажи точний текст помилки та вивід команди. Не придумуй обхідних шляхів.
5. Там, де написано «зупинись і чекай», справді чекай слова користувача.
6. Не додавай рядків-заглушок, TODO-плейсхолдерів чи «спрощених версій» замість реалізації. Або зроби повністю, або скажи, що не зробив.

## 1. Середовище
- ОС Windows, термінал Git Bash. Тільки команди Bash.
- НІКОЛИ не використовуй `cmd /c`, `powershell`, шляхи виду `C:\...`, запис виводу у `c:\*.txt`. Вони підвішують термінал.
- Пакетний менеджер ТІЛЬКИ pnpm (версія з `packageManager` у package.json). Не `npm install`, не `yarn`. Не створюй `package-lock.json`.
- Якщо `pnpm` не знайдено, скажи про це користувачу й зупинись. Не шукай обхідних шляхів.
- Supabase CLI запускай як `npx supabase ...`.

## 2. Git
- Працюємо напряму в `main`: коміти в `main` і `git push origin main` дозволені. Нових гілок не створюй без прохання користувача. Перед роботою: `git branch --show-current` (має бути `main`).
- НІКОЛИ: `git push --force`, `git reset --hard` без прямого прохання, видалення гілок без прохання.
- Один логічний крок = один коміт з осмисленим повідомленням (`feat:`, `fix:`, `chore:`, `docs:`).
- Після `git push` ОБОВ'ЯЗКОВО перевір, що пуш дійшов: `git ls-remote origin refs/heads/<гілка>` має показати хеш твого коміта (`git rev-parse HEAD`). Якщо хеші різні, пуш не відбувся, скажи про це.
- Не коміть секрети: `.env*`, ключі, паролі БД, токени.
- Не додавай у git: `desktop.ini`, `node_modules`, `.next`, тимчасові файли.

## 3. Перевірка перед КОЖНИМ комітом
Виконай і переконайся, що все зелене:
```
pnpm exec tsc --noEmit && pnpm test
```
Червоне = не коміть, спершу виправ. Не вимикай перевірки, не додавай `@ts-ignore`, `any` чи `skip` заради того, щоб пройшло.
Перед відкриттям PR додатково: `pnpm build` (потрібні змінні `NEXT_PUBLIC_SUPABASE_URL` та `NEXT_PUBLIC_SUPABASE_ANON_KEY`).

## 4. Форматування й лінтер
- НЕ запускай `pnpm check`, `pnpm format`, `biome check --write` по всьому проєкту. Це перепише десятки чужих файлів.
- Запускати Biome з `--write` можна лише по файлах, які ти сам створив або змінив у цьому завданні.
- Не форматуй `src/hooks/chat/useDecryptedChat.ts`: його вміст зафіксований.

## 5. База даних (Supabase)
- Міграції тільки ДОДАЄМО новим файлом у `supabase/migrations` (назва `YYYYMMDDHHMMSS_опис.sql`, час новіший за всі наявні). Застосовані міграції не редагуй.
- Міграція має бути адитивною: `create or replace`, `add column if not exists`. Не роби `drop table`, `drop column` і перейменувань без прямого дозволу користувача.
- У `raise exception ... using errcode` код має бути 5 символів (наприклад `'P0001'`). `'400'` недопустимий.
- Не створюй перевантаження SQL-функцій з різною сигнатурою (`rpc_send_message` має бути в ОДНІЙ версії): PostgREST видає `PGRST203`.
- Порядок викочування: 1) локальна перевірка в Docker, 2) `db push --dry-run`, 3) зупинка й підтвердження користувача, 4) `db push` у віддалену базу, 5) `pnpm generate-types`, 6) лише потім деплой фронтенду.
- Локально: `npx supabase start`, `npx supabase db reset`. Docker Desktop має бути запущений (запускає користувач).
- Віддалену базу НЕ змінюй без явного слова користувача («накочуй»). Не виконуй `migration repair`, `db reset --linked`, `db push --include-all` без дозволу.
- Пароль БД питай у користувача й нікуди його не записуй.
- У цій версії Supabase CLI команди за замовчуванням працюють з ЛОКАЛЬНОЮ базою (127.0.0.1:54322). Для віддаленої ЗАВЖДИ додавай `--remote`:
  - `npx supabase migration list --remote` (лише читання)
  - `npx supabase db push --remote --dry-run` (лише показує, що буде застосовано)
  - `npx supabase db push --remote` (змінює віддалену базу, лише після слова користувача «накочуй»)
- Без `--remote` ніколи не вважай, що торкаєшся віддаленої бази. Помилка `ECONNREFUSED 127.0.0.1:54322` означає, що команда цілилась у локальну базу, яка не запущена.
- Віддалений проєкт: Trace (ref `qdvtruuujxmjmmtbsizq`), вже прив'язаний. `link` повторно не запускай без потреби.

## 6. Шифрування (E2EE, Signal-подібне)
- Реалізація в `src/lib/crypto/` (X3DH + Double Ratchet, `@privacyresearch/libsignal-protocol-typescript`).
- `src/lib/crypto/store.ts`: обхід бага бібліотеки (`IDENTITY_CHANGED` у `saveIdentity`). НЕ змінюй.
- Повідомлення розшифровується ОДИН раз (ratchet), результат лежить у локальному кеші `plain-cache.ts` (IndexedDB). Не очищай і не обходь кеш.
- Розшифровка йде послідовно за `created_at`, під `withCryptoLock`. Не розпаралелюй.
- Ніколи не відправляй зашифрований чат відкритим текстом при помилці. Помилка шифрування = повідомлення не йде; текст не губиться (лишається в червоній бульбашці з «Повторити»/«Видалити»).
- Зашифровані повідомлення шле ЛИШЕ черга `src/services/chat/outbox.ts`: послідовно, id генерується один раз, шифротекст і завантажені файли перевикористовуються при повторі, `23505` на повторі = успіх (без дублів). Кожен мережевий крок має тайм-аут. Не шли `rpc_send_message` в обхід черги.
- Вкладення вантажаться у `<chatId>/<auth.uid()>/<uuid>`: цього вимагає RLS-політика INSERT бакета `attachments`.
- Розшифровані вкладення беруться ЛИШЕ через `src/lib/crypto/attachment-cache.ts` (кеш на сесію, один запит на файл). Не завантажуй і не розшифровуй вкладення напряму в компонентах: Virtuoso розмонтовує бульбашки при прокрутці.
- Вкладення зберігаються безстроково (як у Telegram). Не повертай автоочищення бакета `attachments` за віком. Файли видаленого зашифрованого повідомлення прибирає клієнт.
- Чернетки поля вводу живуть лише в пам'яті вкладки; відкритий текст на диск (localStorage тощо) не пишемо.
- Вкладення шифруються в браузері (AES-256-GCM, `encryptFile` / `decryptFile`); у bucket лежить лише шифртекст. Не створюй окремі Supabase-клієнти для їх завантаження.
- Зашифровані повідомлення редагувати не можна.
- Не додавай логів із відкритим текстом, ключами чи вмістом повідомлень.

## 7. Нативний додаток 
- PWA прибрано: немає `manifest.json`, service worker, web-push, банера встановлення. Не повертай їх.
- Додаток = Capacitor-оболонка (`android/`, `capacitor.config.ts`), яка відкриває сайт (`server.url`). Інструкція: `docs/ANDROID.md`.
- Ключ підпису (`*.jks`, `*.keystore`, `android/keystore.properties`) і `google-services.json` НІКОЛИ не комітимо; репозиторій публічний.
- Сповіщення: нативні через FCM (див. docs/ANDROID.md, розділ «Сповіщення»). Edge-функція `send-push-notification` шле FCM HTTP v1 за вебхуками `messages` і `call_signals`; токени в `user_fcm_tokens`. Старі міграції web-push не видаляй. Секрети (`FCM_SERVICE_ACCOUNT`, `google-services.json`) у git не додавай і не друкуй.
- Оновлення інтерфейсу приходять через деплой на Vercel (оболонка завантажує сайт).

## 8. React / Next.js
- Компоненти з хуками, які імпортуються в серверний `layout.tsx`, мають мати `'use client'`.
- Хуки викликай лише на верхньому рівні, без умовних `return` до них.
- `useRef(x).current` не оновлюється: для даних, від яких залежить UI, використовуй стан.
- Не змінюй стан у тілі рендера, тільки в обробниках або `useEffect`.

## 9. Звітування
- У кінці кроку покажи користувачу: що змінено (список файлів), результат `tsc/test`, `git log --oneline -3` і результат `git ls-remote` для гілки.
- Якщо щось з завдання не виконано, напиши це ПЕРШИМ рядком, а не наприкінці.
- Не пиши, що «все готово», якщо перевірки не запускались або червоні.

## 10. Дзвінки (WebRTC)
- Документація: `docs/CALLS.md`. Будь-яка зміна дзвінків = оновити `docs/CALLS.md` (і README/ARCHITECTURE/API_DOCUMENTATION, якщо змінились env, API чи схема).
- Архітектура: один глобальний `CallProvider` у `layout.tsx`; сигнали ТІЛЬКИ через таблицю `call_signals` (Realtime `postgres_changes`), НЕ через broadcast-канали чату і НЕ через хуки на сторінці чату.
- Весь вміст сигналу (SDP, id, media) шифрується Signal-сесією (`encryptSignal`/`decryptSignal`). Ніколи не надсилай SDP/ICE відкритим текстом і не логуй їх.
- Стан дзвінка змінюється лише через чистий `callReducer` (`src/lib/calls/reducer.ts`); нові стани/події додавай з тестами в `reducer.test.ts`.
- `call_signals` не має update/delete policies; нові види сигналів додається міграцією, що змінює CHECK на `kind`.
- Offer старший за 45 с ігнорується; тайм-аут дзвінка 45 с (`RING_TIMEOUT_MS`).
- Компоненти з хуками мають `'use client'`. `Permissions-Policy` у `next.config.ts` має дозволяти `microphone=(self)` (для відео ще й `camera=(self)`).
- Вхідні дзвінки працюють лише при відкритому застосунку (пушів нема); не обіцяй у документації інше.
- Відмова в мікрофоні не завершує дзвінок (`CallPeer.startLocalMedia` не кидає; `enableMic` вмикає пізніше).
- Попап дзвінка має z-index вищий за навбар (`z-[800]`); не опускай його нижче.
- Вікно дзвінка: `z-[1000]` (вище за навбар `z-[800]`), на мобільному на весь екран. Діагностика (`getDiagnostics`) не повинна містити SDP, IP чи ключів.
- TURN-секрети (`CF_TURN_API_TOKEN`, `TURN_CREDENTIAL`) лише на сервері, ніколи в `NEXT_PUBLIC_*` і ніколи в логах/чаті.
- Не повертай стару реалізацію (`useCall`, канал `calls:{chatId}`, таблиця `calls`): вона видалена навмисно.

## 11. Push-сповіщення

- Дозвіл просимо першим і лише з обробника кліку; на сервер нічого не йде до отримання дозволу.
- Стан = дозвіл браузера + підписка в браузері + підтвердження сервера (GET); змінювати лише через `usePushNotifications`/`reconcilePush`, не створювати окремих підписок у компонентах.
- `DELETE /api/push/subscribe` завжди з `?endpoint=` (виклик без нього раніше видаляв усі підписки користувача).
- Endpoint перевіряється `isAllowedPushEndpoint` (білий список push-сервісів, лише https) — захист від SSRF.
- У пуш НЕ кладемо текст повідомлень (E2EE і приватність): лише відправник і `count` непрочитаних.
- Єдиний серверний шлях: `/api/push/notify` (Database Webhook `messages.INSERT` + заголовок `x-webhook-secret`). Edge Function `send-push-notification` застаріла, нових змін в неї не вносимо.
- БД і міграції не чіпати без окремого дозволу користувача.

## 12. Безпека і вкладення

- При E2EE у бакет `attachments` кладуться лише зашифровані blob (`application/octet-stream`); тип файлу не обмежуємо, лише розмір (`useStorageLimits`).
- Нові таблиці: RLS обов'язково (політики з `auth.uid()`), без `using (true)` для даних користувачів.
- Кожна `SECURITY DEFINER` функція має `set search_path = public` (або вужчий) і `revoke ... from public, anon` + `grant ... to authenticated`.
- Не додавай RPC, що приймають plaintext/encrypted_* повз `rpc_send_message`.
- Заборонено `console.log` з email/токенами/ключами; секрети лише в змінних середовища, ніколи в чаті.

## 13. Стандартні сценарії (готові команди)
Виконуй по черзі, показуй реальний вивід. Не придумуй інших команд.

### 13.1 Застосувати патч від користувача (`*.patch`) і запушити в `main`
```bash
git branch --show-current                     # має бути main
git status --short                            # має бути порожньо; інакше: git stash push -u -m "before-patch" і скажи користувачу
git fetch origin
git rev-parse HEAD origin/main                # мають збігатися; інакше зупинись і покажи
git am <файл>.patch                           # впало: git am --abort, покажи помилку, нічого вручну
git log --oneline -5
pnpm install --frozen-lockfile
pnpm exec tsc --noEmit && pnpm test
pnpm build                                    # потрібні NEXT_PUBLIC_SUPABASE_URL і NEXT_PUBLIC_SUPABASE_ANON_KEY
git push origin main                          # без --force
git rev-parse HEAD
git ls-remote origin refs/heads/main          # хеші мають збігатися; лише тоді пиши «запушено»
```
Пуш відхилено (origin/main пішов уперед): `git pull --rebase origin main`, повтори перевірки й пуш. Конфлікт: зупинись і покажи.

### 13.2 Накотити міграції у віддалену базу (ТІЛЬКИ після слова користувача «накочуй»)
```bash
npx supabase migration list --remote          # лише читання: що вже застосовано
npx supabase db push --remote --dry-run       # покажи вивід користувачу
# зупинись і чекай підтвердження
npx supabase db push --remote
npx supabase migration list --remote          # Local і Remote мають збігатися
pnpm generate-types                           # лише якщо схема змінилась; перевір git diff src/types/supabase.ts
```
- Проблема «migration history does not match»: зупинись і покажи вивід. `migration repair` лише з дозволу користувача.
- Міграцію застосовано вручну через SQL Editor: `npx supabase migration repair --status applied <версія> --remote` (версія = цифри на початку імені файлу), і лише з дозволу.
- Пароль БД питай у користувача, нікуди не записуй.

### 13.3 Швидкий статус перед роботою
```bash
git branch --show-current && git status --short && git log --oneline -5
git fetch origin && git log --oneline main..origin/main   # чи є нові коміти на GitHub
```

### 13.5 Оновити apk («онови apk»)
Коли потрібна нова збірка: змінено `android/`, `capacitor.config.ts`, `@capacitor/*` або дозволи/іконку. Зміни лише веб-коду (`src/`) apk НЕ потребують: оболонка завантажує сайт із Vercel, достатньо пушу в `main`.
Передумови (перевір, нічого не друкуй із секретів): `node -v` ≥ 24, `java -version` (21), задано `ANDROID_HOME`, є `android/keystore.properties` (лише `test -f`, вміст не показуй), `npx supabase projects list` показує проєкт (користувач виконав `supabase login`), а міграція бакета `apk` накочена користувачем (`npx supabase migration list --remote`). Чогось немає: зупинись і скажи, чого саме. Міграції сам не накочуй.
```bash
git branch --show-current && git status --short && git fetch origin && git rev-parse HEAD origin/main   # main, чисто, хеші збігаються
# 1. підняти версію в android/version.properties: versionCode +1, versionName за вказівкою користувача (інакше patch+1)
pnpm install --frozen-lockfile
pnpm android:sync
cd android && ./gradlew assembleRelease && cd ..
# результат: android/app/build/outputs/apk/release/app-release.apk (підписаний; ...-unsigned.apk означає, що keystore.properties не спрацював: зупинись)
cp android/app/build/outputs/apk/release/app-release.apk telegraf.apk
npx supabase storage rm --remote ss:///apk/telegraf.apk || true
npx supabase storage cp --remote telegraf.apk ss:///apk/telegraf.apk --content-type application/vnd.android.package-archive --cache-control "max-age=60"
rm telegraf.apk
curl -sI "<NEXT_PUBLIC_SUPABASE_URL>/storage/v1/object/public/apk/telegraf.apk" | head -3   # очікуй HTTP 200 і content-type apk
git add android/version.properties && git commit -m "chore(android): release v<versionName>" && git push origin main
git rev-parse HEAD && git ls-remote origin refs/heads/main            # хеші мають збігатися
```
- Файл у бакеті ЗАВЖДИ `telegraf.apk`: тоді посилання на сайті не змінюється. Кнопка «Додаток» веде в бакет `apk`.
- Ніколи не коміть `*.apk`, `*.jks`, `*.keystore`, `keystore.properties`, `google-services.json`; не друкуй паролі й токени; service_role-ключ агенту не потрібен і не використовується.
- У кінці напиши: версію, посилання на apk і що apk підписаний.
