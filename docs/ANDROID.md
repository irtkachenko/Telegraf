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

## Зміна адреси сайту
`CAP_SITE_URL=https://інший-домен pnpm android:sync`, потім нова збірка.

## Наступні фази
Пуші через FCM (потрібен `android/app/google-services.json`), нативне сховище ключів E2EE, кнопка
завантаження apk на сайті. Див. обговорення в історії проєкту.
