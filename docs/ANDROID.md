# Android-додаток (Capacitor)

Нативна оболонка: WebView відкриває задеплоєний сайт (`server.url` у `capacitor.config.ts`, зараз
`https://telegraf-navy.vercel.app`). Інтерфейс і логіка оновлюються деплоєм на Vercel, **нова збірка
apk потрібна лише для нативних змін** (плагіни, дозволи, іконка, `versionCode`).
Vercel папку `android/` ігнорує (`.vercelignore`).

Нативні дозволи (мікрофон, камера, сповіщення) оголошені в `android/app/src/main/AndroidManifest.xml`:
додаток показує системне вікно дозволу, налаштування сайту в Chrome не потрібні.

## Що потрібно на комп'ютері
- **Node 24+** (Capacitor CLI відмовляється працювати на нижчих версіях; сам сайт працює на Node 22).
- Android Studio (з Android SDK Platform 37 і JDK 21: SDK Manager → SDK Platforms → позначка з API 37) для збірки.

## Одноразово: ключ підпису
```bash
keytool -genkeypair -v -keystore ~/telegraf-release.jks -alias telegraf \
  -keyalg RSA -keysize 2048 -validity 10000
```
Збережіть файл і паролі НАЗАВЖДИ в безпечному місці (менеджер паролів + резервна копія):
без цього ключа apk не оновлюється поверх встановленого. У git ключ не кладемо (`.gitignore`).

Створіть `android/keystore.properties` (він теж у `.gitignore`):
```
storeFile=/абсолютний/шлях/до/telegraf-release.jks
storePassword=...
keyAlias=telegraf
keyPassword=...
```

## Версія
`android/version.properties` (`versionCode` лише зростає, `versionName` для людей). Піднімайте перед КОЖНОЮ новою збіркою.

## Кнопка завантаження на сайті
`ApkDownloadButton` у навбарі показується лише на Android у браузері (не в самому додатку: User-Agent з `TelegrafApp`).
Адреса: `NEXT_PUBLIC_APK_URL` або за замовчуванням публічний бакет `apk` у Supabase Storage.

## Збірка apk
```bash
pnpm install
pnpm android:sync                                 # синхронізує конфіг і плагіни в android/
cd android
./gradlew assembleRelease                         # версія береться з android/version.properties
# результат: android/app/build/outputs/apk/release/app-release.apk
```
Без `keystore.properties` збереться непідписаний apk, який телефон не встановить.

## Випуск apk (Supabase Storage)
apk лежить у публічному бакеті `apk` (створюється міграцією `20261203090000_apk_bucket.sql`) під незмінною
назвою `telegraf.apk`; кнопка «Додаток» на сайті веде саме туди. Окремого API чи адмінки немає:
файл завантажує Supabase CLI під вашим входом (`supabase login`), права запису в бакет мають лише власники проєкту.
```bash
# одноразово: supabase login   і   npx supabase link --project-ref qdvtruuujxmjmmtbsizq
cp android/app/build/outputs/apk/release/app-release.apk telegraf.apk
npx supabase storage rm --remote ss:///apk/telegraf.apk || true      # прибрати стару версію (якщо є)
npx supabase storage cp --remote telegraf.apk ss:///apk/telegraf.apk \
  --content-type application/vnd.android.package-archive --cache-control "max-age=60"
rm telegraf.apk
curl -sI "https://<ref>.supabase.co/storage/v1/object/public/apk/telegraf.apk" | head -5   # має бути 200
```
Адреса завантаження: `https://<ref>.supabase.co/storage/v1/object/public/apk/telegraf.apk`.

## Встановлення на телефон
Android дозволить встановлення лише після «Установка з невідомих джерел» для браузера, з якого
качаєте apk; Play Protect може показати попередження для додатка не з Google Play.
Нову версію можна ставити поверх старої, якщо підпис той самий і `versionCode` більший.

## Вхід через Google в додатку
Google забороняє OAuth усередині WebView, тому в додатку вхід відкривається в системній вкладці Chrome
(`@capacitor/browser`), а назад повертає deep link `app.telegraf.messenger://auth?code=...`
(`NativeAuthBridge` передає код на `/auth/callback` уже в додатку, де лежить PKCE-верифікатор).
Одноразово в Supabase: Authentication -> URL Configuration -> Redirect URLs додати
`app.telegraf.messenger://**`. Зміна нативна, тож потрібна нова збірка apk («онови apk»).

## Сповіщення (FCM)
Повідомлення й дзвінки приходять нативними пушами (Firebase Cloud Messaging), навіть коли додаток закритий.
Вміст повідомлень наскрізно зашифрований, тому пуш його не містить: заголовок «Telegraf», текст
«Нове повідомлення» / «Вхідний дзвінок». Ім'я відправника показується, лише якщо секрет `PUSH_SHOW_SENDER=true`.

Одноразове налаштування (виконує власник проєкту):
1. Firebase: Android-додаток `app.telegraf.messenger`, файл `google-services.json` у `android/app/` (він у `.gitignore`).
2. Firebase -> Project settings -> Service accounts -> Generate new private key. Збережіть JSON поза проєктом.
3. Секрети функції (не коміть ключ):
   `npx supabase secrets set FCM_SERVICE_ACCOUNT="$(cat <шлях до ключа>.json)"` (у PowerShell:
   `$j = Get-Content -Raw <шлях>; npx supabase secrets set "FCM_SERVICE_ACCOUNT=$j"`).
   Необов'язково: `npx supabase secrets set PUSH_SHOW_SENDER=true`.
4. Міграція `20261204120000_fcm_tokens.sql` (таблиця токенів і RPC) і деплой функції:
   `npx supabase functions deploy send-push-notification`.
5. Database Webhooks (Dashboard -> Database -> Webhooks), обидва викликають edge-функцію `send-push-notification`:
   `messages` (INSERT) і `call_signals` (INSERT).
6. Нова збірка apk (плагін і `google-services.json` потрапляють у додаток лише при збірці).

Перевірка: увійдіть у додаток (з'явиться запит на сповіщення, дозвольте), закрийте його й напишіть із
іншого акаунта. Токени дивіться в таблиці `user_fcm_tokens`; логи функції: Dashboard -> Edge Functions.

## Зміна адреси сайту
`CAP_SITE_URL=https://інший-домен pnpm android:sync`, потім нова збірка.

## Наступні фази
Нативне сховище ключів E2EE, сервіс переднього плану для дзвінків у фоні.
