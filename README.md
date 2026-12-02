# VAULT RUNNER: NEON PROTOCOL

2.5D-платформер в духе Mario с видом сбоку: главный герой — гонщик из первой
части VAULT RUNNER (куртка с янтарной полосой, зелёный визор, импульсный
бластер). Обязательные элементы: **Цифровой Фокус** — замедление времени,
и **Matrix-уклонение** — bullet-time с afterimage-следом.

Визуальная проекция — **side-scroll + depth**: gameplay остаётся на плоскости
`z=0`, а руины, неон и передний план разделены по Z с перспективой. Мир
состоит из трёх атмосферных секторов: неоновые руины Matrix, радиоактивная
пустошь Fallout и Шоссе Ярости Mad Max.

У каждого сектора своя палитра, туман, пыль и процедурная музыка. Переход
между секторами отмечается HUD-баннером.

Визуальный стиль и звук перенесены из `Dmirii/Gta0` (VAULT RUNNER, часть 1):
тёмный зелёный люминофор `#39FF88`, янтарь `#FFB84D`, cyan `#38E8FF`,
CRT/терминальная эстетика; процедурный Web Audio с тремя треками
FM-01 RAZOR NEON / FM-02 NIGHTCALL 1986 / FM-03 MATRIX RAVE и замедлением
музыки в фокусе. Один код работает в браузере и внутри Android APK.

**Играть:** https://dmirii.github.io/VAULT-RUNNER-2/

## Запуск локально

```bash
python3 -m http.server 8080
# http://localhost:8080
```

## Управление

| Действие | Клавиатура | Телефон |
| --- | --- | --- |
| Бег | `←` `→` / `A` `D` | кнопки `◀` `▶` |
| Прыжок / двойной прыжок | `Space` / `↑` / `W` | кнопка `↑` |
| Цифровой Фокус (замедление) | удерживать `Shift` | удерживать `◈` |
| Matrix-уклонение | `Shift` + `↓` | кнопка `⤨` |
| Бластер | `X` / `J` / `K` / ЛКМ | кнопка `●` |
| Следующий трек | `N` | кнопка в HUD |
| Пауза | `P` / `Esc` | системная пауза при сворачивании |
| Звук / музыка | `M` | — |

В углу работает CABIN CAM — анимированный портрет гонщика из первой части:
моргание, движение в такт бегу, реакция на Matrix-уклонение. Под ним — код
текущего трека.

Пауза включается автоматически, когда вкладка/приложение сворачивается.

## Геймплей

- Длинный side-scrolling уровень: 3 сектора, платформы, лестницы, ямы, шипы,
  низкие перекрытия, чекпоинты и финальный выход. Первый сектор — безопасная
  обучающая зона без врагов.
- Враги: наземные `walker`-дроиды и летающие `drone`, которые стреляют
  красными болтами. По ним можно прыгать сверху или стрелять.
- Matrix-уклонение даёт короткое неуязвимое окно: пуля в этот момент
  замедляется, засчитывается «УКЛОНЕНИЕ +50» и возвращает фокус.
- Цифровой Фокус тратит шкалу, замедляет мир до `0.3×`, а во время
  уклонения — до `0.16×`; музыка переключается на `slowBpm` и фильтруется.
- Кристаллы пополняют фокус, чекпоинты лечат, за финиш начисляется бонус
  за время и оставшееся HP. Рекорд сохраняется в `localStorage`.

## Структура

```
index.html                 # canvas + CABIN CAM + подключение скриптов
assets/driver-sheet.jpg    # спрайт-лист гонщика из первой части (13 кадров)
favicon.svg                # Vault-шестерня из первой части
js/audio.js                # WebAudio: 3 трека, общие шины, SFX, matrix()
js/world.js                # тайловый уровень, враги, чекпоинты (VRWorld)
js/game.js                 # физика, фокус/уклонение, рендер, ввод, HUD
android/                   # нативный WebView-проект (Gradle)
  app/src/main/java/.../MainActivity.java
  app/build.gradle         # копирует index.html + js/** в assets
.github/workflows/android-apk.yml
scripts/test-game.js       # headless smoke-тест игровой логики
```

Android-сборка не хранит копию игры: задача `copyWebGame` забирает свежие
`index.html` и `js/**` из корня репозитория на каждой сборке.

## Проверки

```bash
npm run check   # node --check для всех JS
npm test        # headless smoke-тест (физика, фокус, уклонение, чекпоинты)
```

## Android APK / AAB

Требования локально: JDK 17, Android SDK (platform 35, build-tools 35.0.0),
Gradle 8.10.2.

```bash
cd android
gradle assembleDebug                                  # тестовый APK
gradle assembleRelease bundleRelease \
  -PversionCode=2 -PversionName=2.0.0                 # release APK + AAB
```

Подпись release включается, если в окружении заданы:

- `KEYSTORE_FILE` — путь к `.keystore`/`.jks`;
- `KEYSTORE_PASSWORD`;
- `KEY_ALIAS`;
- `KEY_PASSWORD`.

Без этих переменных собирается unsigned release; CI в этом случае публикует debug APK.

### GitHub Actions

Workflow `.github/workflows/android-apk.yml` запускается вручную
(`workflow_dispatch`) или при push в `main` при изменениях в `js/**`,
`index.html`, `android/**` и самом workflow. На `arena/*` он не запускается,
чтобы не плодить лишние сборки.

Для подписанной RuStore-сборки добавь секреты репозитория:

| Секрет | Значение |
| --- | --- |
| `RUSTORE_KEYSTORE_BASE64` | `base64 -w0 release.keystore` |
| `RUSTORE_KEYSTORE_PASSWORD` | пароль хранилища |
| `RUSTORE_KEY_ALIAS` | alias ключа |
| `RUSTORE_KEY_PASSWORD` | пароль ключа |

Если секреты заданы, собираются подписанные APK + AAB и публикуются в релиз
`v<versionName>`. Если нет — собирается debug APK и обновляется prerelease
`test-apk` с файлом `vault-runner-test.apk` для установки на телефон.

Перед каждой загрузкой в RuStore увеличивай `versionCode` минимум на 1
(`versionName` — видимая версия).

## GitHub Pages

Pages настроен на публикацию из корня ветки `arena/c03e66bf-vault-runner-2`
(`Settings → Pages → Build and deployment → Deploy from a branch`). При каждом
push с изменениями `index.html` или `js/**` GitHub пересобирает сайт
автоматически.