# Podcaster

## Запуск локальной станции

Из корня выполните `make local` и откройте [пульт](http://127.0.0.1:8080). Нужен Go 1.25.5. Синтетические кадры, переключение комнат, чат и имитация сбоя работают в памяти без медиасервисов. Команда `make lite` запускает сборку без чата. Для тестов используйте `make check race`.

[Справочник локального API и команд](docs/local.md) · [Точка входа для агентов](docs/agents/README.md)

## О проекте

Прототип собственной интерактивной станции. Цель первого выпуска — соединить двух удалённых ведущих в одной сцене и показать зрителям общий эфир с чатом.

- [База знаний и карта проекта](docs/README.md)
- [Медиастенд dev с LiveKit, Rust и FFmpeg](docs/development.md)
- [План закрытого MVP](TODO.md)
- [Agent workflow for Codex and OpenCode](docs/agents/README.md)

Для режима dev на macOS установите FFmpeg через `brew install ffmpeg`. Для ручной работы с NATS доступен CLI `brew install nats-io/nats-tools/nats`. Сервер NATS запускается в Compose.
