# VAULT RUNNER

Неоновый аркадный раннер: три полосы, прыжки, подкаты, монеты, кристаллы, щит и магнит. Один код работает в браузере и внутри Android APK (WebView-обёртка).

## Запуск в браузере

Открой `index.html` или раздай папку любым статическим сервером:

```bash
python3 -m http.server 8080
# http://localhost:8080
```

Управление:

| Действие | Клавиатура | Телефон |
| --- | --- | --- |
| Сменить полосу | `←` `→` / `A` `D` | свайп влево/вправо |
| Прыжок | `↑` / `W` / `Space` / `Enter` | свайп вверх или тап |
| Подкат | `↓` / `S` | свайп вниз |
| Пауза | `P` / `Esc` | кнопка в HUD |
| Звук | `M` | кнопка в HUD |

Пауза включается автоматически, когда вкладка/приложение сворачивается.

## GitHub Pages

Игра опубликована как статический сайт: **https://dmirii.github.io/VAULT-RUNNER-2/**

Pages настроен на публикацию из корня ветки `arena/c03e66bf-vault-runner-2`
(`Settings → Pages → Build and deployment → Deploy from a branch`).
При каждом push с изменениями `index.html` или `js/**` GitHub пересобирает сайт
автоматически — отдельный workflow не нужен.

## Структура

```
index.html                 # canvas + подключение скриптов
js/audio.js                # WebAudio: SFX, музыка, mute (VRAudio)
js/world.js                # генератор полос и препятствий (VRWorld)
js/game.js                 # рендер, физика, ввод, HUD, состояния
android/                   # нативный WebView-проект (Gradle)
  app/src/main/java/.../MainActivity.java
  app/build.gradle         # копирует index.html + js/** в assets
.github/workflows/android-apk.yml
scripts/test-game.js       # headless smoke-тест игровой логики
```

Android-сборка не хранит копию игры: задача `copyWebGame` забирает свежие `index.html` и `js/**` из корня репозитория на каждой сборке. Поэтому изменения в JS сразу попадают в APK.

## Проверки

```bash
npm run check   # node --check для всех JS
npm test        # headless smoke-тест (мир, столкновения, рестарт)
```

## Android APK / AAB

Требования локально: JDK 17, Android SDK (platform 35, build-tools 35.0.0), Gradle 8.10.2.

```bash
cd android
gradle assembleDebug                                  # тестовый APK
gradle assembleRelease bundleRelease \
  -PversionCode=2 -PversionName=1.1.0                 # release APK + AAB
```

Подпись release включается, если в окружении заданы:

- `KEYSTORE_FILE` — путь к `.keystore`/`.jks`;
- `KEYSTORE_PASSWORD`;
- `KEY_ALIAS`;
- `KEY_PASSWORD`.

Без этих переменных собирается unsigned release; CI в этом случае публикует debug APK.

### GitHub Actions

Workflow `.github/workflows/android-apk.yml` запускается вручную (`workflow_dispatch`) или при push в `main` / `arena/*` при изменениях в `js/**`, `index.html`, `android/**` и самом workflow.

Для подписанной RuStore-сборки добавь секреты репозитория:

| Секрет | Значение |
| --- | --- |
| `RUSTORE_KEYSTORE_BASE64` | `base64 -w0 release.keystore` |
| `RUSTORE_KEYSTORE_PASSWORD` | пароль хранилища |
| `RUSTORE_KEY_ALIAS` | alias ключа |
| `RUSTORE_KEY_PASSWORD` | пароль ключа |

Если секреты заданы, собираются подписанные APK + AAB и публикуются в релиз `v<versionName>`. Если нет — собирается debug APK и обновляется prerelease `test-apk` с файлом `vault-runner-test.apk` для установки на телефон.

Перед каждой загрузкой в RuStore увеличивай `versionCode` минимум на 1 (`versionName` — видимая версия).