# Запуск и проверка прототипа

Для разработки без медиа используйте [автономную станцию](local.md). Здесь описан профиль `make dev`. Он собирает исходный Go API и Rust-адаптер, запускает Compose и три Vite-приложения. Нужны инструменты ниже, Make и curl. Первый запуск может загружать зависимости и нативную библиотеку WebRTC. После Ctrl+C выполните `make dev-down`. Ниже приведён ручной эквивалент для диагностики.

## Локальный запуск

Проверенные локальные инструменты — Go 1.25.5, Cargo 1.92, Node 24.13, Yarn 4.12, FFmpeg с libx264 и AAC. Для полного прогона нужен Docker Compose. CLI NATS необязателен. Выполняйте блоки из корня в отдельных терминалах.

```sh
docker compose -f infrastructure/docker-compose.yml config --quiet
docker compose -f infrastructure/docker-compose.yml up -d
docker compose -f infrastructure/docker-compose.yml ps
```

Дождитесь запуска NATS. Убедитесь, что LiveKit и MediaMTX не перезапускаются. При ошибке откройте `docker compose -f infrastructure/docker-compose.yml logs --tail 80`.

```sh
cd backend && go run .
```

```sh
cd adapter && cargo run --release --locked
```

```sh
cd frontend && yarn install && yarn dev
```

| Узел | Адрес по умолчанию | Настройки |
| --- | --- | --- |
| Conference, Mixer, Viewer | `localhost`, порты 3001, 3002, 3003 | `apps/*/.env.example`, общий `VITE_API_URL`, дополнительно `VITE_LIVEKIT_URL` в conference |
| Go | HTTP 8080 | Константы [main.go](../backend/main.go) |
| LiveKit | 7880, TCP 7881, UDP 50000–50050 | [livekit.yaml](../infrastructure/livekit.yaml) |
| NATS | 4222, мониторинг 8222, WS 9222 | [nats.conf](../infrastructure/nats.conf) |
| MediaMTX | RTMP 1935, HLS 8888, API 9997 | [mediamtx.yml](../infrastructure/mediamtx.yml) |

Адреса `localhost` привязаны к машине каждого клиента. Такой запуск рассчитан на один компьютер. Не выставляйте прототип в публичную сеть. Для второго устройства понадобится согласовать доступные адреса API, WebRTC, HLS и защищённый браузерный контекст.

## Ручной контроль

1. Откройте `http://localhost:3001` в двух браузерных профилях. Войдите в `Studio1` под разными именами, проверьте камеру и микрофон. Используйте наушники.
2. Откройте `http://localhost:3003` и `http://localhost:3002`. Запустите эфир в микшере. Сопоставьте `curl -fsS http://localhost:8080/api/status`, появление бота, получение HLS и движение изображения. Первый ответ API может опережать поток.
3. Проверьте `curl -fsS http://localhost:8888/live/test/index.m3u8`. В браузере проверьте загрузку сегментов, звук и движение губ. Наличие манифеста само по себе не доказывает воспроизведение.
4. Остановите эфир, запустите снова. Сравните процессы FFmpeg и потребление CPU до и после. Для диагностики используйте [план измерений](architecture/media.md).
5. Остановите приложения через Ctrl+C, затем из корня выполните `docker compose -f infrastructure/docker-compose.yml down`.

## Базовые проверки на срезе e1fe510

Выполнены на macOS arm64 с установленными зависимостями. Пустой кеш, подключение камер и живой эфир в этот аудит не входили.

| Каталог | Команда | Результат |
| --- | --- | --- |
| Корень | `docker compose -f infrastructure/docker-compose.yml config --quiet` | Конфигурация читается, ключ `version` устарел |
| `backend` | `gofmt -l main.go` и `go test -mod=readonly ./...` | Формат в порядке, тестовых файлов нет. Использован временный GOCACHE |
| `adapter` | `cargo test --locked --offline` | Собралось, 0 тестов |
| `adapter` | `cargo fmt --check` | Расхождения в `src/main.rs` |
| `frontend` | `yarn workspace @app/viewer lint` и `yarn workspace @app/viewer build` | Прошли для всех трёх приложений с подстановкой имени. Viewer и conference предупреждают о чанках крупнее 500 кБ |
| `frontend` | `yarn prettier --check 'apps/*/src/**/*.{tsx,css}'` | Прошло |
| `frontend` | `yarn build` | Ошибка `workspaces run` в Yarn 4 |
| `frontend` | `yarn workspaces foreach -A --exclude podcaster run build` | Рабочий обход для всех приложений |

После среза восстановлен `backend/go.sum`, исправлен общий `yarn build`, добавлен `yarn lint`, удалены устаревшая версия Compose и фиктивная переменная. Версии образов ещё не закреплены.
