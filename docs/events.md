# Контракты станции

Браузер получает конфигурацию через `GET /api/config`. Ведущий и зритель входят через `POST /api/login`. Гость обменивает ссылку или одноразовый код через `POST /api/guest`. Сервер выдаёт короткий токен LiveKit только участникам и рендеру.

| Операция | Путь |
| --- | --- |
| Подключить и закрыть звонок | POST `/api/studio/join`, `/api/studio/close` |
| Гость | POST `/api/studio/invite`, `/api/studio/revoke` |
| Просмотр | GET `/api/studio/sharing`, POST `/api/studio/viewers` с mode public, private или invite |
| Управление | POST `/api/studio/start` с Idempotency-Key, `/api/studio/{run}/stop`, `/api/studio/mix` |
| Статус и SSE | GET `/api/rooms/{room}/broadcast`, `/api/rooms/{room}/events` |
| Программа и присутствие | GET `/api/program/{run}/{name}`, POST `/api/presence` |
| Запись | POST `/api/studio/{run}/record` с флагом start, GET `/api/studio/file` |
| Архив ведущего | GET `/api/studio/recordings`, GET `/api/studio/recordings/{id}/file.ts` или `index.m3u8`, POST `/api/studio/recordings/{id}/edit` с title или delete |

Полная регистрация маршрутов в [сервере](../backend/internal/studio/server.go). Все операции студии требуют прав ведущего. Для локального запуска без ключа администратора эти права есть у любого клиента.

Воркер по [gRPC](../contracts/render.proto) запрашивает назначение методом Poll. Report передаёт версию применённого микса, ошибку или очередной сегмент с номером и идентификатором назначения. [Координатор](../backend/internal/program/bus.go) отвергает устаревшее назначение, игнорирует повтор и отклоняет пропуск сегмента.
