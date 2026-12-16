# Исходный код

| Область | Вход |
| --- | --- |
| Сигналики | [Дизайн-код и профили приложений](../design/DESIGN.md), [стили и компоненты](../frontend/src/signaliki), [макет](../frontend/src/design-preview), [проверка](../tests/browser/design.py) |
| Radio | [Go-команда](../backend/cmd/radio/main.go), [сервер](../backend/internal/radio), [клиент](../frontend/src/radio), [общая локализация](../frontend/src/language.ts), [проверка](../tests/browser/radio.py) |
| Запуск и состояние | [Makefile](../Makefile), [локальный контроллер](../scripts/station.py), [определение адреса](../scripts/address.sh) |
| Сервер | [Точка входа](../backend/cmd/server/main.go), [студия](../backend/internal/studio), [доступ](../backend/internal/auth), [HTTPS](../backend/internal/lan) |
| Состояние | [Эфир](../backend/internal/broadcast), [чат](../backend/internal/chat), [комната](../backend/internal/room) |
| Программа | [Сегменты, микс и запись](../backend/internal/program), [архив](../backend/internal/recording) |
| Медиа | [LiveKit](../backend/internal/rtc), [воркер](../backend/cmd/renderer), [рендер](../backend/internal/render), [сцены](../backend/internal/scenes), [GPU](../renderer-bevy) |
| Протокол | [Protobuf](../contracts/render.proto), [сгенерированный Go](../backend/internal/wire) |
| Браузер | [Студия и просмотр](../frontend/src/main.tsx), [приглашения](../frontend/src/Sharing.tsx), [архив](../frontend/src/Archive.tsx), [сайты](../frontend/sites) |
| Развёртывание | [Compose](../infrastructure/server.yaml), [внешний Gateway](../infrastructure/external.yaml), [Caddy](../infrastructure/Caddyfile), [Nginx](../infrastructure/gateway.conf.template), [SSH](../scripts/deploy.py), [релизы](../scripts/remote.py) |
| Автономная проверка | [Симулятор](../backend/cmd/simulator), [синтетические сцены](../backend/media/scenes) |
| Тесты | [Go](../backend/tests), [браузер](../tests/browser), [управление запуском](../tests/scripts), [CI](../.github/workflows/station.yml) |
