# Контракты станции

Браузер получает конфигурацию через `GET /api/config`. Ведущий и зритель входят через `POST /api/login`. Гость обменивает ссылку или одноразовый код через `POST /api/guest`. Сервер выдаёт короткий токен LiveKit только участникам и рендеру.

| Операция | Путь |
| --- | --- |
| Подключить и закрыть звонок | POST `/api/studio/join`, `/api/studio/close`. JOIN принимает client арендованного источника |
| Источник ведущего | POST `/api/studio/source` с client и claim/release/joined. Ответ active/owned/joined; одна серверная аренда на 12 секунд, неограниченное число контрольных вкладок |
| Гость | POST `/api/studio/invite`, `/api/studio/revoke` |
| Просмотр | GET `/api/studio/sharing`, POST `/api/studio/viewers` с mode public, private или invite |
| Управление | POST `/api/studio/prepare` и `/api/studio/start` с Idempotency-Key и опциональным `{"empty":true}`, `/api/studio/{run}/stop`, `/api/studio/mix`. START публикует готовый предпросмотр текущего запуска |
| Статус и SSE | GET `/api/rooms/{room}/broadcast`, `/api/rooms/{room}/events`. Фазы: idle, preparing, ready, starting, live, stopping, ended, failed; failure содержит безопасный код причины |
| Программа и присутствие | Публичный GET `/api/program/{run}/{name}` только в live; приватный GET `/api/studio/preview/{run}/{name}` для ведущего в ready/live; POST `/api/presence` |
| Чат запуска | GET/POST `/api/rooms/{room}/broadcast/{run}/messages` и GET `/events` под ним только в starting/live. История и права проверяются для конкретного run |
| Запись | POST `/api/studio/{run}/record` с флагом start, GET `/api/studio/file` |
| Архив ведущего | GET `/api/studio/recordings`, GET `/api/studio/recordings/{id}/file.ts` или `index.m3u8`, POST `/api/studio/recordings/{id}/edit` с title или delete |

Полная регистрация маршрутов в [сервере](../backend/internal/studio/server.go). Все операции студии требуют прав ведущего. Для локального запуска без ключа администратора эти права есть у любого клиента.

Воркер по [gRPC](../contracts/render.proto) запрашивает назначение методом Poll. Poll также служит heartbeat: `/api/desk` ведущего возвращает `renderer` со значением unknown, healthy или unavailable. Job содержит `allow_empty` для программы без обязательного входа ведущего. Report передаёт версию применённого микса, безопасный код ошибки или очередной сегмент с номером и идентификатором назначения. [Координатор](../backend/internal/program/bus.go) отвергает устаревшее назначение, игнорирует повтор и отклоняет пропуск сегмента. Подтверждение микса означает обработку PCM воркером, а не воспроизведение соответствующего HLS-сегмента зрителем.
