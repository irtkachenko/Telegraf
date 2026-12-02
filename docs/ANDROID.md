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
Адреса: `NEXT_PUBLIC_APK_URL` або за замовчуванням GitHub Releases `releases/latest/download/telegraf.apk`.

## Збірка apk
```bash
pnpm install
pnpm android:sync                                 # синхронізує конфіг і плагіни в android/
cd android
./gradlew assembleRelease                         # версія береться з android/version.properties
# результат: android/app/build/outputs/apk/release/app-release.apk
```
Без `keystore.properties` збереться непідписаний apk, який телефон не встановить.

## Випуск на GitHub Releases
Файл завжди називаємо однаково (`telegraf.apk`), тоді посилання
`https://github.com/irtkachenko/Telegraf/releases/latest/download/telegraf.apk` не змінюється.
```bash
cp android/app/build/outputs/apk/release/app-release.apk telegraf.apk
gh release create v1.0.1 telegraf.apk --title "v1.0.1" --notes "Що змінилось"
rm telegraf.apk
```

## Встановлення на телефон
Android дозволить встановлення лише після «Установка з невідомих джерел» для браузера, з якого
качаєте apk; Play Protect може показати попередження для додатка не з Google Play.
Нову версію можна ставити поверх старої, якщо підпис той самий і `versionCode` більший.

## Зміна адреси сайту
`CAP_SITE_URL=https://інший-домен pnpm android:sync`, потім нова збірка.

## Наступні фази
Пуші через FCM (потрібен `android/app/google-services.json`), нативне сховище ключів E2EE, кнопка
завантаження apk на сайті. Див. обговорення в історії проєкту.
