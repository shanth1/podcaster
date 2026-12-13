# Пробный запуск станции на Linux

Для первого эфира с другом достаточно одного VPS с публичным IPv4 и двух DNS-имён. На нём работают Caddy, Go, LiveKit и отдельный процесс рендера с FFmpeg. Ведущий и гость разговаривают через WebRTC. Зритель получает готовую программу по HLS. Рендер можно перенести на Mac. [Сначала проверьте эфир локально](mvp.md).

**Граница доступа.** Пример создаёт разные ключи для студии и просмотра. Передавайте зрителю только WATCH_KEY. Для открытой станции оставьте WATCH_KEY пустым. Гость входит по приглашению. Участники чата ограничены восемью попытками отправки за пять секунд на IP. Модерации, персональных аккаунтов и постоянной БД нет.

## 1. Подготовьте сервер

Установите Docker с Compose v2, OpenSSL и curl. Направьте A-записи `station.example.org` и `rtc.example.org` на IPv4 сервера. Замените оба имени своими. Для начальной проверки используйте прямые DNS-записи.

| Порты на сервере | Получатель | Назначение |
| --- | --- | --- |
| TCP 80 и 443 | Caddy | [Автоматический HTTPS](https://caddyserver.com/docs/automatic-https), сайт, API, WSS сигнализации |
| UDP 7882 | LiveKit | Медиатрафик WebRTC |
| TCP 7881 | LiveKit | Резервный маршрут WebRTC |

Проверьте правила сети провайдера и самого сервера. Внутри Compose Go слушает HTTP 8090 и gRPC 18091, LiveKit API слушает 7880. Caddy направляет запросы воркера по HTTP/2 на внутренний gRPC. Caddy не пересылает медиатрафик. См. [порты LiveKit](https://docs.livekit.io/home/self-hosting/ports-firewall/). При закрытом UDP и недоступном TCP может понадобиться [TURN](https://docs.livekit.io/home/self-hosting/deployment/). В этом профиле он отключён.

## 2. Доставьте зафиксированный код

Из корня локального репозитория передайте выбранный коммит на сервер с доступом по SSH. Пример создаёт отдельный каталог для каждой версии. Нужен пользователь с правами на Docker.

```sh
server=deploy@station.example.org
rev=$(git rev-parse --short HEAD)
ssh "$server" "mkdir -p ~/podcaster/$rev"
git archive HEAD | ssh "$server" "tar -x -C ~/podcaster/$rev"
echo "$rev"
```

## 3. Настройте и запустите

На сервере подставьте выведенную ревизию. Создайте `~/podcaster/station.env` один раз. Сохраните ключ студии в менеджере паролей. Секрет LiveKit нужен исключительно серверным процессам. Не отправляйте эти значения гостям или в Git.

```sh
cd ~/podcaster
umask 077
if [ ! -e station.env ]; then
  {
    echo WEB_DOMAIN=station.example.org
    echo RTC_DOMAIN=rtc.example.org
    echo "STUDIO_KEY=$(openssl rand -hex 32)"
    echo "WORKER_KEY=$(openssl rand -hex 32)"
    echo "WATCH_KEY=$(openssl rand -hex 32)"
    echo "LIVEKIT_SECRET=$(openssl rand -hex 32)"
  } > station.env
fi
vi station.env
rev=YOUR_REVISION
cd "$HOME/podcaster/$rev/infrastructure/mvp"
cp "$HOME/podcaster/station.env" .env
sudo install -d -m 0700 -o 65532 -g 65532 recordings
docker compose -f server.yaml config --quiet
docker compose -f server.yaml up -d --build
docker compose -f server.yaml ps
```

При обновлении установки прошлого прототипа добавьте в station.env новые ключи WORKER_KEY и WATCH_KEY. Каталог recordings принадлежит UID 65532 процесса web. При каждой новой ревизии создавайте его заново или подключайте существующий каталог через override Compose. Файлы прошлых выпусков остаются в каталоге прежней ревизии. Следите за объёмом диска. Сборка выполняется на сервере. Docker скачивает инструменты и зависимости Go и Node. Имя проекта Compose закреплено в [server.yaml](../infrastructure/mvp/server.yaml), сертификаты хранятся в именованных томах.

## 4. Примите эфир

1. Дождитесь выдачи сертификатов. Выполните `curl -i https://station.example.org/healthz`. Ответ 204 проверяет Caddy и Go. В браузере откройте `https://rtc.example.org/` и проверьте ответ LiveKit.
2. Откройте `https://station.example.org/studio`, введите `STUDIO_KEY`, включите устройства и начните эфир. Пригласите гостя по одноразовой ссылке. Дайте зрителю `https://station.example.org/watch` и его отдельный ключ.
3. Проверьте звук, видео и чат из другой сети, например по мобильной связи. Обновите просмотр, скачайте короткую запись у ведущего, завершите эфир и запустите ещё один.
4. Если доступен только сайт, проверьте сертификат второго домена, публичный IP, UDP и TCP. Логи доступны через `docker compose -f server.yaml logs --tail=80 web render livekit caddy`. Перед передачей логов удалите адреса участников и токены.

## Вариант с рендером на Mac

Вне эфира добавьте в окружение сервера `RENDER_SIGNAL_URL=wss://rtc.example.org`. Замените домен, перенесите обновлённый station.env в .env и выполните `docker compose -f server.yaml up -d --build --scale render=0`. Повторяйте флаг при последующих обновлениях. На Mac из той же ревизии выполните `make mvp-build` с [локальными зависимостями](mvp.md). Установите переменную окружения `WORKER_KEY` из сохранённого значения и запустите из корня проекта.

```sh
WORKER_URL=https://station.example.org bin/station-render
```

Mac сам обращается к API и LiveKit. Не открывайте входящие порты Mac. Программа идёт с Mac секундными сегментами через gRPC на сервер. Запись при таком размещении остаётся на сервере. Держите Mac активным. При потере воркера на длительное время эфир завершится с ошибкой. Верните воркер и запустите новый эфир. Для возврата на VPS удалите RENDER_SIGNAL_URL из .env, остановите локальный процесс и выполните `docker compose -f server.yaml up -d --scale render=1`.

Для [рендера на Metal](bevy.md) соберите `make bevy-build` и запустите вместо обычного воркера следующий вариант с тем же `WORKER_KEY`.

```sh
WORKER_URL=https://station.example.org BEVY_RENDERER="$PWD/renderer-bevy/target/release/station-bevy" bin/station-render
```

Mac получает через LiveKit исходные потоки обоих участников, даже если ведущий использует ноутбук. Он сводит звук, собирает один видеокадр и кодирует общую программу. Сервер принимает один поток программы и раздаёт его всем зрителям. Учитывайте входящий трафик камер на Mac и исходящий трафик HLS на сервере.

### Проверка без VPS

На Mac с Docker Compose v2 с поддержкой `!override` и [Playwright](mvp.md) можно проверить раздельный запуск. Из корня выполните следующие команды.

```sh
make mvp-build bevy-build
BEVY_RENDERER="$PWD/renderer-bevy/target/release/station-bevy" sh tests/browser/hybrid.sh
```

Сценарий запускает Linux-сборку сайта, Caddy и LiveKit в отдельном проекте Compose. Воркер Mac проверяет сертификат координатора через `WORKER_CA_FILE`, указывающий на тестовый PEM. Для публичного сертификата оставьте эту переменную пустой. Браузеры используют HTTPS и WSS, воркер подключается к сигнализации LiveKit по loopback через WS. Порты TCP 19443, 19444, 19880 и 19881 и UDP 19882 должны быть свободны. В конце тест останавливает свои контейнеры. Публичные DNS, внешний WSS воркера и маршрутизация через интернет требуют отдельной проверки.

## Обновление и откат

Сначала завершите эфир и скачайте запись. Выберите каталог нужной ревизии, повторите копирование `.env`, проверку и `up -d --build`. Для отката повторите то же с предыдущей ревизией. Команда `docker compose -f server.yaml down` останавливает установку. Перезапуск Go сбрасывает сессии, приглашения и чат.

Проверен локальный запуск серверных контейнеров, включая отдельный Linux-воркер, с тестовым TLS, адресом локального интерфейса и синтетическими устройствами в Chromium. Проверка публичных сертификатов, внешних сетей, нагрузки и [стоимости трафика](operations.md) остаётся за первым серверным прогоном.
