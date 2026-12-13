# Индекс исходного дерева

## Автономная сборка

| Точка входа | Назначение |
| --- | --- |
| [Makefile](../Makefile), [go.mod](../go.mod), [CLI](../cmd/station/main.go) | Профили, настройки, запуск и завершение |
| [Сборка](../internal/station/app.go), [полная](../internal/station/chat.go), [lite](../internal/station/lite.go) | Композиция модулей и встраивание интерфейса |
| [Комнаты](../internal/room/room.go), [эфир](../internal/broadcast/service.go), [адаптер памяти](../internal/broadcast/memory/store.go) | Владение состоянием |
| [Симулятор](../internal/broadcast/simulator/engine.go), [кадр](../internal/broadcast/simulator/frame.go), [каталог сцен](../media/scenes/catalog.go) | Тестовый сигнал, [Orbit](../media/scenes/orbit/scene.json) и [Relay](../media/scenes/relay/scene.json) |
| [HTTP эфира](../internal/broadcast/transport/http.go), [общие JSON и SSE](../internal/httpapi/http.go) | [Локальный API](local.md) |
| [Пульт и просмотр](../internal/station/web/index.html), [поведение](../internal/station/web/studio.js), [подписки](../internal/station/web/feed.js), [стили](../internal/station/web/studio.css) | Стенд разработки без Node |
| [Чат](../internal/chat/chat.go), [панель](../internal/chat/panel.html) | Опциональная история по комнатам |
| [Тесты эфира](../internal/broadcast/service_test.go), [чат](../internal/chat/chat_test.go), [сцены](../media/scenes/catalog_test.go) | Проверки модулей |
| [Границы](../tests/architecture/imports_test.go), [E2E](../tests/e2e/local_test.go), [полная](../tests/e2e/chat_test.go), [lite](../tests/e2e/lite_test.go), [CI](../.github/workflows/station.yml) | Автоматические проверки |

## Станция с WebRTC

| Точка входа | Назначение |
| --- | --- |
| [CLI](../mvp/main.go), [модуль](../mvp/go.mod) | Изоляция зависимостей LiveKit от автономной сборки |
| [Студия](../mvp/internal/studio/server.go), [тест](../mvp/internal/studio/server_test.go) | Роли, приглашение, управление запуском, общий чат и SSE |
| [Адаптер](../mvp/internal/rtc/livekit.go), [тест](../mvp/internal/rtc/livekit_test.go) | Права в звонке и закрытие комнаты |
| [Приложение](../frontend/apps/station/src/main.tsx), [API](../frontend/apps/station/src/api.ts), [чат](../frontend/apps/station/src/Chat.tsx) | Экраны студии, гостя и зрителя |
| [Захват](../frontend/apps/station/src/devices.ts), [панель](../frontend/apps/station/src/DevicePanel.tsx) | Доступ к устройствам и выбор входов |
| [Медиа](../frontend/apps/station/src/media.ts), [вывод](../frontend/apps/station/src/Stage.tsx), [плеер](../frontend/apps/station/src/Program.tsx) | Устройства, подписки, индикатор микрофона и HLS |
| [Микшер](../frontend/apps/station/src/Mixer.tsx), [звонок](../frontend/apps/station/src/useCall.ts), [сайты](../frontend/apps/station/sites) | Раздельные состояния эфира, звонка и профиля |
| [Контракт](../mvp/internal/wire/render.proto), [координатор](../mvp/internal/program/bus.go), [запись](../mvp/internal/program/recording.go) | Назначение воркера, HLS, подтверждения настроек, файл |
| [Воркер](../mvp/cmd/render/main.go), [входы](../mvp/internal/render/inputs.go), [декодеры](../mvp/internal/render/decode.go) | Получение задания, сигнал VP8 и Opus |
| [Каталог](../mvp/internal/scenes/catalog.go), [композиция](../mvp/internal/render/canvas.go), [кодирование](../mvp/internal/render/encoder.go) | 2D и 3D, часы программы, процесс FFmpeg |
| [Bevy](../renderer-bevy/src/main.rs), [WGSL](../renderer-bevy/src/scene.wgsl), [обмен кадрами](../mvp/internal/render/bevy.go) | [Эксперимент на GPU](bevy.md) |
| [LAN](../infrastructure/mvp/lan.sh), [сертификаты и WSS](../mvp/internal/lan/lan.go) | [Два устройства в одной сети](lan.md) |
| [Локальный запуск](../infrastructure/mvp/local.sh), [Compose](../infrastructure/mvp/server.yaml), [Dockerfile](../infrastructure/mvp/Dockerfile), [Caddy](../infrastructure/mvp/Caddyfile) | [Прогон MVP](mvp.md) и [деплой](deploy.md) |
| [Playwright](../tests/browser/mvp.py) | Проверка WebRTC в Chromium с синтетическими устройствами |

## Прототип dev

**Срез `e1fe510`** · 68 файлов в Git · 29 коммитов. Код и конфигурация прочитаны по компонентам, lock-файлы проверены по записям зависимостей, одинаковые ресурсы сгруппированы. Исключены локальные настройки, установленные зависимости, результаты сборок и записи. Новые страницы перечислены в [навигации](README.md). [Инструкции](../AGENTS.md) вошли в Git с коммитом `82cd7b1`. После среза добавлен [go.sum](../backend/go.sum) для API прототипа.

### Точки входа

| Компонент | Где искать поведение |
| --- | --- |
| Go | `main` регистрирует четыре HTTP-обработчика. `createLiveKitToken` выдаёт доступ, `clearMediaMtxStream` отправляет DELETE. |
| Rust | `main` читает NATS. `start_render_session` и `stop_render_session` управляют комнатами. `RoomMixerState` хранит участников. `spawn_*_receiver` принимают треки, `spawn_*_engine` создают выход. |
| Conference | `handleConnect` получает токен, `LiveKitRoom` публикует аудио и видео. |
| Mixer | `sendCommand` отправляет намерение. `addLog` хранит пять сообщений. |
| Viewer | Три `useEffect` отвечают за присутствие, статус и HLS. `toggleMute` управляет только локальным звуком. |

### Файлы вне приложений

| Путь | Назначение |
| --- | --- |
| [.gitignore](../.gitignore) | Исключения сборки и записей |
| [README.md](../README.md) | Вход в проект и зависимости для macOS |
| [adapter/.gitignore](../adapter/.gitignore) | Исключение target |
| [adapter/Cargo.lock](../adapter/Cargo.lock) | Зафиксированный граф Cargo |
| [adapter/Cargo.toml](../adapter/Cargo.toml) | Rust 2021, LiveKit, Tokio, async-nats |
| [adapter/build.rs](../adapter/build.rs) | Флаг линковки macOS |
| [adapter/src/main.rs](../adapter/src/main.rs) | Весь процесс обработки медиа |
| [backend/go.mod](../backend/go.mod) | Go 1.25.5, LiveKit protocol и NATS |
| [backend/main.go](../backend/main.go) | Весь HTTP API и состояние |
| [docs/events.md](../docs/events.md) | Формат команд, уточнён в базе знаний |
| [frontend/.editorconfig](../frontend/.editorconfig) | Отступы и LF |
| [frontend/.gitattributes](../frontend/.gitattributes) | Правила Git для Yarn |
| [frontend/.gitignore](../frontend/.gitignore) | Исключения Yarn и локальных переменных |
| [frontend/.prettierrc](../frontend/.prettierrc) | Формат TypeScript и JSX |
| [frontend/.yarnrc.yml](../frontend/.yarnrc.yml) | Установка через node_modules |
| [frontend/README.md](../frontend/README.md) | Заголовок фронтенда |
| [frontend/package.json](../frontend/package.json) | Workspaces, запуск Vite и Prettier |
| [frontend/tsconfig.base.json](../frontend/tsconfig.base.json) | Общие строгие настройки TypeScript |
| [frontend/yarn.lock](../frontend/yarn.lock) | Граф пакетов Yarn |
| [infrastructure/docker-compose.yml](../infrastructure/docker-compose.yml) | Сервисы, порты, тома |
| [infrastructure/livekit.yaml](../infrastructure/livekit.yaml) | Сигнализация и WebRTC |
| [infrastructure/mediamtx.yml](../infrastructure/mediamtx.yml) | RTMP, HLS, API и настройки записи |
| [infrastructure/nats.conf](../infrastructure/nats.conf) | NATS, мониторинг и WebSocket |

### Три приложения в `frontend/apps/`

Каждая ссылка ведёт к отдельному файлу. У приложений совпадают настройки ESLint, три tsconfig, исключения Git и шаблонные SVG.

| Назначение | Conference | Mixer | Viewer |
| --- | --- | --- | --- |
| Настройки Vite | [.env.example](../frontend/apps/conference/.env.example) | [.env.example](../frontend/apps/mixer/.env.example) | [.env.example](../frontend/apps/viewer/.env.example) |
| Локальные исключения | [.gitignore](../frontend/apps/conference/.gitignore) | [.gitignore](../frontend/apps/mixer/.gitignore) | [.gitignore](../frontend/apps/viewer/.gitignore) |
| ESLint и React Hooks | [eslint.config.js](../frontend/apps/conference/eslint.config.js) | [eslint.config.js](../frontend/apps/mixer/eslint.config.js) | [eslint.config.js](../frontend/apps/viewer/eslint.config.js) |
| Страница и favicon | [index.html](../frontend/apps/conference/index.html) | [index.html](../frontend/apps/mixer/index.html) | [index.html](../frontend/apps/viewer/index.html) |
| Скрипты и пакеты | [package.json](../frontend/apps/conference/package.json) | [package.json](../frontend/apps/mixer/package.json) | [package.json](../frontend/apps/viewer/package.json) |
| Иконка Vite | [public/vite.svg](../frontend/apps/conference/public/vite.svg) | [public/vite.svg](../frontend/apps/mixer/public/vite.svg) | [public/vite.svg](../frontend/apps/viewer/public/vite.svg) |
| Стили приложения | [src/App.css](../frontend/apps/conference/src/App.css) | [src/App.css](../frontend/apps/mixer/src/App.css) | [src/App.css](../frontend/apps/viewer/src/App.css) |
| Интерфейс и логика | [src/App.tsx](../frontend/apps/conference/src/App.tsx) | [src/App.tsx](../frontend/apps/mixer/src/App.tsx) | [src/App.tsx](../frontend/apps/viewer/src/App.tsx) |
| Шаблонный SVG | [src/assets/react.svg](../frontend/apps/conference/src/assets/react.svg) | [src/assets/react.svg](../frontend/apps/mixer/src/assets/react.svg) | [src/assets/react.svg](../frontend/apps/viewer/src/assets/react.svg) |
| Базовые стили | [src/index.css](../frontend/apps/conference/src/index.css) | [src/index.css](../frontend/apps/mixer/src/index.css) | [src/index.css](../frontend/apps/viewer/src/index.css) |
| React StrictMode | [src/main.tsx](../frontend/apps/conference/src/main.tsx) | [src/main.tsx](../frontend/apps/mixer/src/main.tsx) | [src/main.tsx](../frontend/apps/viewer/src/main.tsx) |
| Сборка приложения | [tsconfig.app.json](../frontend/apps/conference/tsconfig.app.json) | [tsconfig.app.json](../frontend/apps/mixer/tsconfig.app.json) | [tsconfig.app.json](../frontend/apps/viewer/tsconfig.app.json) |
| Связи проектов | [tsconfig.json](../frontend/apps/conference/tsconfig.json) | [tsconfig.json](../frontend/apps/mixer/tsconfig.json) | [tsconfig.json](../frontend/apps/viewer/tsconfig.json) |
| Сборка конфигурации | [tsconfig.node.json](../frontend/apps/conference/tsconfig.node.json) | [tsconfig.node.json](../frontend/apps/mixer/tsconfig.node.json) | [tsconfig.node.json](../frontend/apps/viewer/tsconfig.node.json) |
| Порт Vite | [vite.config.ts](../frontend/apps/conference/vite.config.ts) | [vite.config.ts](../frontend/apps/mixer/vite.config.ts) | [vite.config.ts](../frontend/apps/viewer/vite.config.ts) |

## Обновление

Сравните `git diff --name-status e1fe510 HEAD`, `git status --short` и `git ls-files`. Учтите новые точки входа, удалите ссылки на исчезнувшие файлы. Для повторного аудита укажите новую ревизию и объём среза. Изменения в lock-файлах проверяйте вместе с манифестами.
