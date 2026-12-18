# Контракты станции

Браузер получает конфигурацию через `GET /api/config`. Ведущий и зритель входят через `POST /api/login`. Гость обменивает ссылку или одноразовый код через `POST /api/guest`. Сервер выдаёт короткий токен LiveKit только участникам и рендеру.

## Звонок и доступ

`GET /api/config` возвращает `authorized` для управления и `access` для просмотра. При действующем гостевом участии ответ также содержит `guest` и `call`. Вкладка гостя привязывает запросы пульта, аренды и медиабилета к `X-Studio-Membership` и `X-Studio-Call`, отправку в чат — к `X-Studio-Membership`. Сервер сверяет их с подписанной cookie. Одного ID недостаточно для доступа.

| Операция | Путь и данные |
| --- | --- |
| Вход гостя | POST `/api/guest` с `{code}` принимает PIN или секрет ссылки. Возвращает `{guest,call}` и подписанную cookie. С действующей cookie можно восстановить участие без кода |
| Источник | POST `/api/studio/source` или `/api/guest/source` с `client` и флагами `claim/release/joined/force`. Ответ `active/owned/joined`. Аренда действует 12 секунд отдельно для ведущего и каждого гостя |
| Вход в медиа | POST `/api/studio/join` или `/api/guest/join` с `client` владельца аренды возвращает `url,token,identity,call,expiresAt` |
| Завершение звонка | POST `/api/studio/close` с `id,revision` из `sharing.call` завершает звонок вне активной программы. При смене звонка или состава участников сервер возвращает `409 revision_conflict` и сохраняет действующий звонок |
| Снимок | GET `/api/studio/sharing` или поле `sharing` в GET `/api/desk` ведущего. В `call` входят id, capacity, guests, invitations и revision. В `viewers` входят mode, invitation при наличии, sessions и revision |
| Гости | POST `/api/studio/invite` с `revision`, `/api/studio/revoke` с `revision,id` приглашения или `/api/studio/kick` с `revision,id` участника |
| Зрители | POST `/api/studio/viewers` с `revision,mode` (open или code), `/api/studio/viewers/invite` с `revision`, `/api/studio/viewers/revoke` с `revision,sessions`. Флаг sessions отзывает также выданные временные пропуска |

Изменения sharing принимают текущую ревизию своей части и возвращают обновлённый снимок. При `409 revision_conflict` пульт перечитывает снимок и показывает конфликт. Старую команду автоматически не повторяет. При `503 media_cleanup_failed` право уже отозвано, удаление из LiveKit не подтверждено. Повторный запрос медиабилета требует действующей сессии и аренды. Устаревшая гостевая вкладка получает `403 kicked` или `403 call_closed` при смене звонка. Подробнее в [модели звонка](architecture/call.md).

Сигнализация `/rtc` и `/rtc/*` проходит через проверку подписи и текущего звонка в Studio. Клиент передаёт один билет в `access_token` либо в заголовке Bearer. При смене звонка или удалении гостя шлюз отклоняет повторное подключение с прежним билетом. Cookie приложения в LiveKit не передаются.

## Эфир

| Операция | Путь и данные |
| --- | --- |
| Управление | POST `/api/studio/prepare` и `/api/studio/start` с Idempotency-Key и опциональным `{"empty":true}`, `/api/studio/{run}/stop`, `/api/studio/mix`. START публикует готовый предпросмотр текущего запуска |
| Статус и SSE | GET `/api/rooms/{room}/broadcast`, `/api/rooms/{room}/events`. Фазы: idle, preparing, ready, starting, live, stopping, ended, failed; failure содержит безопасный код причины |
| Программа и присутствие | Доступный зрителю GET `/api/program/{run}/{name}` только в live; приватный GET `/api/studio/preview/{run}/{name}` для ведущего в ready/live; POST `/api/presence` |
| Чат запуска | GET/POST `/api/rooms/{room}/broadcast/{run}/messages` и GET `/events` под ним только в starting/live. История и права проверяются для конкретного run. POST принимает только text. Сервер определяет role, authorId и name по сессии |
| Запись | POST `/api/studio/{run}/record` с флагом start, GET `/api/studio/file` |
| Архив ведущего | GET `/api/studio/recordings`, GET `/api/studio/recordings/{id}/file.ts` или `index.m3u8`, POST `/api/studio/recordings/{id}/edit` с title или delete |

Полная регистрация маршрутов в [сервере](../backend/internal/studio/server.go). Все операции студии требуют прав ведущего. В локальном профиле без ключа переход на `/studio` выдаёт браузеру права ведущего. Для проверки изоляции ролей используйте защищённый профиль LAN и отдельные контексты браузера. Микс хранит усиление каждого участника в `levels[identity]`. Пульт отправляет полный набор каналов, `scene`, `effect` (пустая строка, `mono`, `sepia`), `engine` (`auto`, `cpu`, `server`, `gpu`), упорядоченный массив `sources` и текущую `revision`. Сервер принимает только перестановку действующих пар `{owner,kind}`. Владелец берётся из LiveKit, вид равен `camera` или `screen`. Изменение состава увеличивает ревизию. Устаревший микс, чужой источник, повтор и смена движка во время программы получают `409 invalid_mix`.

В ответе `/api/desk` ведущего есть `engines` с возможностями доступных воркеров и `layouts` со схемами панелей для каталога. При числе источников меньше двух схемы иллюстрируют четыре входа. Поля `applied`, `actual` и `fallback` задаёт сервер по отчёту воркера. Поле `actual` различает `gpu`, `cpu`, `server` и пустое значение до подтверждения. Режим `gpu` при потере Bevy завершает программу с `gpu_failed`.

В `/api/config` признак сцены `gpuOnly` по умолчанию ложен. Если он установлен, координатор отклоняет сочетание с `cpu` или `server`, в `auto` требует GPU и запрещает резервную отрисовку на CPU. Смена на такую сцену во время программы требует подтверждённого `actual=gpu`.

Возможность `engines.cpu` означает наличие внешнего воркера, в том числе запущенного с GPU. `engines.server` означает серверный процесс. `engines.gpu` означает наличие GPU-рендера. Порядок `auto` при назначении — GPU, сервер, внешний CPU. Можно сохранять предпочтение при отсутствии воркера. Запуск без подходящего исполнителя возвращает `503 renderer_unavailable`.

Координатор принимает воркеры с `protocol=2` и признаками `gpu` и `server`. Состав видео в Job передаётся отдельно от уровней звука. Одна аренда закреплена за одним воркером до конца запуска.

Воркер по [gRPC](../contracts/render.proto) запрашивает назначение методом Poll. Poll также служит heartbeat: `/api/desk` ведущего возвращает `renderer` со значением unknown, healthy или unavailable. Job содержит `allow_empty` для программы без обязательного входа ведущего. Report передаёт версию применённого микса, безопасный код ошибки или очередной сегмент с номером и идентификатором назначения. [Координатор](../backend/internal/program/bus.go) отвергает устаревшее назначение, игнорирует повтор и отклоняет пропуск сегмента. Подтверждение микса означает обработку кадра и PCM воркером. Зритель получит соответствующий HLS-сегмент с задержкой.
