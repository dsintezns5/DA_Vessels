# 1. Анализ DonationAlerts API под задачу «3D-виджеты на GitHub Pages»

Дата проверки документации: 2026-11-28. Источник: `https://www.donationalerts.com/apidoc`.

---

## 1.1. Что именно должно происходить

```
Донат на аккаунте DA  →  Centrifugo WebSocket (real-time)  →  OBS Browser Source  →  3D-анимация
```

Ключевое требование — **мгновенная реакция в реальном времени** без постоянных HTTP-запросов.
Поэтому основой транспорта служит WebSocket-сервер **Centrifugo** (`wss://centrifugo.donationalerts.com/connection/websocket`),
а REST API v1 (`https://www.donationalerts.com/api/v1`) используется минимально:
1. Узнать `user.id` и `socket_connection_token` при старте;
2. Получить подписанный сервером `token` для приватных каналов Centrifugo;
3. Догнать пропущенные донаты при переподключении после обрыва сети.

---

## 1.2. Необходимые методы API (минимальный достаточный набор)

| # | Назначение | Метод / URL | OAuth Scope | Зачем в проекте |
|---|------------|-------------|-------------|-----------------|
| 1 | Регистрация OAuth-приложения | `https://www.donationalerts.com/application/clients` | — | Получить публичный `client_id` (App ID). `client_secret` на статике **не используется**. |
| 2 | Авторизация (Implicit flow) | `GET https://www.donationalerts.com/oauth/authorize?client_id=...&redirect_uri=...&response_type=token&scope=...&state=...` | `oauth-user-show` `oauth-donation-subscribe` `oauth-donation-index` `oauth-goal-subscribe` | Возвращает `access_token` в `#hash` браузера без обмена кода и без серверного секрета. |
| 3 | Профиль и socket-токен | `GET /api/v1/user/oauth` | `oauth-user-show` | Возвращает `data.id` (для имени канала), `data.socket_connection_token` (JWT для Centrifugo), `data.name`, `data.avatar`. |
| 4 | Подписка на приватные каналы | `POST /api/v1/centrifuge/subscribe`<br>`{"channels":["$alerts:donation_<id>"],"client":"<uuidv4>"}` | по каналу | Выдаёт подписанный `token` для входа в приватные каналы `$alerts:donation_<id>` и `$goals:goal_<id>`. |
| 5 | Real-time события донатов | `WSS wss://centrifugo.donationalerts.com/connection/websocket`<br>канал `$alerts:donation_<user_id>` | `oauth-donation-subscribe` | **Главный push-источник** новых донатов (JSON-протокол Centrifugo). |
| 6 | История донатов (догон) | `GET /api/v1/alerts/donations?page=1` | `oauth-donation-index` | Догон событий после реконнекта WS, дедупликация по `id`, отображение последнего доната. |
| 7 | Real-time цели (опционально) | канал `$goals:goal_<user_id>` | `oauth-goal-subscribe` | Режим «Цель сбора»: уровень сосуда синхронизируется с `raised_amount / goal_amount`. |

### Осознанно НЕ используемые методы

- `POST /oauth/token` (`authorization_code` и `refresh_token`) — требуют `client_secret`, хранить который на GitHub Pages небезопасно и невозможно. У DA implicit-токен живёт `expires_in ≈ 631 151 999 с` (~20 лет), поэтому серверный refresh не нужен.
- `POST /api/v1/custom_alert` (`oauth-custom_alert-store`) — отправляет алерт в *штатный* виджет DA, а нам нужно рисовать свой 3D-виджет.
- `merchandise*`, `merchandise_sale` — рекламный B2B API с доступом по запросу и подписью `SHA256(... + client_secret)`.
- `$polls:poll_<id>` — на первом этапе не требуется, но архитектура `centrifugo.js` / `source.js` позволяет подключить его без переписывания рендера.

### Формат события доната (идентичен в REST и WS)

```json
{
  "id": 30530030,
  "name": "donation",
  "username": "Ivan",
  "message_type": "text",
  "message": "Hello!",
  "amount": 500,
  "amount_main": 500,
  "currency": "RUB",
  "is_shown": 0,
  "created_at": "2019-09-29 09:00:00",
  "shown_at": null
}
```

- `id` — уникальный ключ для LRU-дедупликации;
- `amount` / `amount_main` + `currency` — вычисление нормализованной силы анимации (`power`) и пополнение цели/сессии;
- `username`, `message` — отображение в стилизованной OBS-подписи.

### Протокол подключения к Centrifugo

1. Открыть `wss://centrifugo.donationalerts.com/connection/websocket`.
2. Отправить handshake с `socket_connection_token`:
   ```json
   {"params":{"token":"<socket_connection_token>"},"id":1}
   ```
   Получить `result.client` (UUIDv4).
3. Выполнить `POST /api/v1/centrifuge/subscribe` с `{"channels":["$alerts:donation_<id>"],"client":"<uuid>"}` → получить `{channels:[{channel, token}]}`.
4. Отправить подписку в WS:
   ```json
   {"params":{"channel":"$alerts:donation_<id>","token":"<channel_token>"},"method":1,"id":2}
   ```
5. Принимать NDJSON-фреймы (несколько JSON-объектов через `\n` в одном сообщении), обрабатывать keepalive-пинги и публикации (`result.data.data` в v2/v3 и `push.pub.data` в v4).

---

## 1.3. Ограничения платформы и API, диктующие архитектуру

1. **Лимит запросов: 60 req/min на приложение** (1 запрос/сек). REST-запросы делаются только при старте (2 шт.) и после разрыва WS (1 шт.). Поллинг полностью исключён.
2. **GitHub Pages — чистая статика.** Нет серверного кода, БД и секретов.
3. **Строгое совпадение `redirect_uri`** (включая путь репозитория `/DA_Vessels/auth.html`).
4. **URL Fragment (`#...`) никогда не отправляется на HTTP-сервер** — безопасно хранить сжатый конфиг виджета и OAuth-токен для OBS в `#hash`.
5. **OBS Browser Source (CEF) изолирован от обычного браузера пользователя** (`localStorage` Chrome недоступен из OBS) ⇒ вся конфигурация и токен обязаны передаваться в самой OBS-ссылке (`#c=...&k=...`).
6. **Звук**: воспроизводить аудио-алерт не нужно (его играет штатный виджет DA, иначе будет эхо/дубль).

---

## 1.4. Главная техническая преграда: CORS на REST API

REST-эндпоинты `https://www.donationalerts.com/api/v1/*` **не возвращают** заголовок `Access-Control-Allow-Origin`.
Из-за этого браузер (и OBS CEF) на домене `*.github.io` блокирует ответы двух REST-вызовов:
- `GET /api/v1/user/oauth`
- `POST /api/v1/centrifuge/subscribe` (и опционально `GET /api/v1/alerts/donations`)

При этом:
- **OAuth-редирект** — обычная навигация (CORS не применяется) ✅
- **Centrifugo WebSocket** (`wss://centrifugo.donationalerts.com`) — браузерный WebSocket не ограничен CORS ✅

### Архитектурное решение

- В репозиторий включён минимальный открытый **Cloudflare Worker** (`worker/da-relay.js`, ~70 строк, бесплатный тариф 100 000 req/day).
- Воркер пропускает **только 3 пути белого списка DA**, пробрасывает лишь `Authorization` и `Content-Type`, не хранит и не логирует токены, поддерживает ограничение `ALLOWED_ORIGIN`.
- Клиент `api.js` поддерживает работу с релеем (и прямой запрос, если DA включит CORS или пользователь запускает локальный прокси), при CORS-ошибке выдаёт понятную диагностику, а не «молча ломается».
- **Демо-режим** работает мгновенно без токена, OAuth и релея — можно настраивать виджеты и тестировать в OBS сразу после открытия сайта.

---

## 1.5. Требования к 3D-визуализации (не SVG и не «дешёвое 3D»)

| Визуальное качество | Техническая реализация в WebGL2 / Three.js |
|---|---|
| **Блеск, стекло, преломление** | PBR `MeshPhysicalMaterial` (`transmission`, `ior`, `thickness`, `clearcoat`, `iridescence`, `dispersion`) + процедурная HDR-студия через `PMREMGenerator` с софтбоксами и rim-панелями (без внешних `.hdr`). |
| **Прозрачность и глубина сиропа/мёда** | Закон Бугера—Ламберта—Бера в шейдере жидкости (`exp(-depth * absorption)`), подповерхностное свечение, каустики и светящийся мениск. |
| **Живая плещущаяся жидкость** | Точный внутренний профиль сосуда `r_inner(y)` → 64-точечный LUT в вершинном шейдере поверхности-мениска + 2D пружинный маятник плескания (`SloshPendulum`) + концентрические волны удара от доната. |
| **Упругость (слайм)** | Вершинная деформация сферическими гармониками (`l=2, 3`) + `SquashStretch` пружины + гелевый `transmission` + светящееся ядро. |
| **Пламя** | Истинный 3D Raymarching объёмного FBM-поля с физическим градиентом чёрного тела, мерцающим светом и спиральным вихрем искр. |
| **Воздушность и пушистость (облако)** | Истинный 3D Raymarching кучевого облака с вторичным light-march самозатенением и фазовой функцией Хеньи—Гринстейна (серебристый контур), а не спрайты/сферы. |
| **Свечение с прозрачным фоном OBS** | Собственный alpha-preserving HDR пост-процессор: MSAA `HalfFloat` RT → bright-pass → 3-уровневый separable blur → ACES tonemap с формулой `outA = effA + bloomA * (1 - effA)` в premultiplied-пространстве. |
| **Стили (пиксель-арт и др.)** | 6 встроенных режимов пост-обработки: `cinematic`, `pixel` (квантование сетки + Bayer 4×4 дизеринг + палитра + Sobel-контур), `toon`, `ps1`, `neon`, `clay`. |

---

## 1.6. Матрица рисков и митигаций

| Риск | Решение |
|---|---|
| Обрыв WebSocket во время стрима | Экспоненциальный реконнект (1 → 2 → 4 → … → 30 с) + догон через `/alerts/donations` |
| Дублирование донатов при реконнекте | LRU-кэш показанных `donation.id` (до 500 ID) |
| Шквал мелких донатов подряд | Очередь с приоритетом, фильтром минимальной суммы и авто-схлопыванием серии мелких донатов |
| Утечка токена на стриме | Токен только в `#hash`, маскировка в UI, предупреждение, опция демо-ссылки без токена, кнопка «Забыть токен» |
| Слабый GPU / высокая нагрузка OBS | 3 пресета качества (`low`/`medium`/`high`), кап DPR, авто-деградация при FPS < 40 |
| Отсутствие WebGL2 в старом OBS | Проверка контекста при старте и понятное сообщение с инструкцией |
