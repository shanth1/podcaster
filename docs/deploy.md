# Пробный запуск станции на Linux

Для первого эфира с другом достаточно одного VPS с публичным IPv4 и двух DNS-имён. На нём работают Caddy, Go и LiveKit. Ведущий открывает студию с Mac, браузеры получают треки через сервер. Тяжёлого рендера на Mac пока нет. [Сначала проверьте эфир локально](mvp.md).

**Граница доступа.** Ключ защищает студию. Просмотр и чат доступны всем, кто может открыть сайт. Для закрытого показа ограничьте доступ к сайту на уровне сети, например адресами участников. В этой сборке нет модерации, ограничения частоты сообщений или постоянной БД. Для чувствительных разговоров такой публичный стенд не подходит.

## 1. Подготовьте сервер

Установите Docker с Compose v2, OpenSSL и curl. Направьте A-записи `station.example.org` и `rtc.example.org` на IPv4 сервера. Замените оба имени своими. Для начальной проверки используйте прямые DNS-записи.

| Порты на сервере | Получатель | Назначение |
| --- | --- | --- |
| TCP 80 и 443 | Caddy | [Автоматический HTTPS](https://caddyserver.com/docs/automatic-https), сайт, API, WSS сигнализации |
| UDP 7882 | LiveKit | Медиатрафик WebRTC |
| TCP 7881 | LiveKit | Резервный маршрут WebRTC |

Проверьте правила сети провайдера и самого сервера. Go слушает 8090, LiveKit API слушает 7880 только внутри Compose. Caddy не пересылает медиатрафик. См. [порты LiveKit](https://docs.livekit.io/home/self-hosting/ports-firewall/). При закрытом UDP и недоступном TCP может понадобиться [TURN](https://docs.livekit.io/home/self-hosting/deployment/). В этом профиле он отключён.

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
    echo "LIVEKIT_SECRET=$(openssl rand -hex 32)"
  } > station.env
fi
vi station.env
rev=YOUR_REVISION
cd "$HOME/podcaster/$rev/infrastructure/mvp"
cp "$HOME/podcaster/station.env" .env
docker compose -f server.yaml config --quiet
docker compose -f server.yaml up -d --build
docker compose -f server.yaml ps
```

Сборка выполняется на сервере. Docker скачивает инструменты и зависимости Go и Node. Имя проекта Compose закреплено в [server.yaml](../infrastructure/mvp/server.yaml), сертификаты хранятся в именованных томах.

## 4. Примите эфир

1. Дождитесь выдачи сертификатов. Выполните `curl -i https://station.example.org/healthz`. Ответ 204 проверяет Caddy и Go. В браузере откройте `https://rtc.example.org/` и проверьте ответ LiveKit.
2. Откройте `https://station.example.org/studio`, введите `STUDIO_KEY`, включите устройства и начните эфир. Пригласите гостя по одноразовой ссылке. Дайте зрителю `https://station.example.org/watch`.
3. Проверьте звук, видео и чат из другой сети, например по мобильной связи. Обновите просмотр, скачайте короткую запись у ведущего, завершите эфир и запустите ещё один.
4. Если доступен только сайт, проверьте сертификат второго домена, публичный IP, UDP и TCP. Логи доступны через `docker compose -f server.yaml logs --tail=80 web livekit caddy`. Перед передачей логов удалите адреса участников и токены.

## Обновление и откат

Сначала завершите эфир и скачайте запись. Выберите каталог нужной ревизии, повторите копирование `.env`, проверку и `up -d --build`. Для отката повторите то же с предыдущей ревизией. Команда `docker compose -f server.yaml down` останавливает установку. Перезапуск Go сбрасывает сессии, приглашения и чат.

Проверен локальный запуск серверных контейнеров с тестовым TLS, адресом локального интерфейса и синтетическими устройствами в Chromium. Проверка публичных сертификатов, внешних сетей, нагрузки и [стоимости трафика](operations.md) остаётся за первым серверным прогоном.
