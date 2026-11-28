# 2. Архитектура проекта «DA Vessels — 3D-виджеты для DonationAlerts»

## 2.1. Архитектурные принципы

1. **Одна кодовая база — два экрана.** Конфигуратор (`index.html`) и OBS-оверлей (`widget.html`) используют один и тот же 3D-движок, шейдеры, пост-процессинг и виджеты. Превью на сайте на 100% совпадает с картинкой в OBS.
2. **Конфигурация как данные.** Каждый виджет описывает свои настройки декларативной JSON-схемой (`schema`). Панель настроек строится автоматически из схемы. Добавление нового 3D-виджета не требует правок UI, кодека или оверлея.
3. **Состояние живёт в ссылке.** Вся конфигурация кодируется в `#hash` ссылки (`#c=<deflate+base64url>&k=<token>`). Никакого бэкенда и базы данных — 100% статический хостинг на GitHub Pages.
4. **Изоляция транспорта от графики.** Источники событий (DonationAlerts / Demo / Manual) отправляют нормализованные события в общую шину и очередь (`queue.js`). 3D-виджеты не знают про DonationAlerts API.
5. **Прозрачность и HDR — фундамент пайплайна.** Все материалы, объёмные шейдеры и bloom спроектированы под premultiplied alpha с абсолютно чистым прозрачным фоном OBS.

---

## 2.2. Слои приложения

```
┌────────────────────────────────────────────────────────────────────────────┐
│  PRESENTATION                                                              │
│  index.html (Конфигуратор)            widget.html (OBS Browser Source)     │
│  auth.html  (OAuth Implicit Callback) 404.html    (Fallback)               │
└──────────────────┬───────────────────────────────────┬─────────────────────┘
                   │                                   │
┌──────────────────▼───────────────────────────────────▼─────────────────────┐
│  APP LAYER     configurator.js  ·  overlay.js  ·  labels.js                │
│  Связывает UI ⇄ Config ⇄ 3D Engine ⇄ Event Source ⇄ Alert Queue ⇄ Labels   │
└──────────────────┬───────────────────────────────────┬─────────────────────┘
                   │                                   │
┌──────────────────▼───────────────┐   ┌───────────────▼─────────────────────┐
│  GFX ENGINE (Three.js + GLSL)    │   │  DATA / DA TRANSPORT                │
│  engine.js    сцена/камера/FPS   │   │  source.js     единый источник      │
│  studio.js    HDR PMREM студия   │   │  oauth.js      implicit + CSRF      │
│  post.js      alpha-HDR+6 стилей │   │  api.js        REST + relay/CORS    │
│  materials.js PBR + проц. карты  │   │  centrifugo.js WS (v2/v3 & v4)      │
│  profiles.js  r(y) + LUT сэмплер │   └───────────────┬─────────────────────┘
│  liquid.js    объём+мениск GLSL  │                   │
│  volume.js    raymarch огонь/обл │   ┌───────────────▼─────────────────────┐
│  physics.js   пружины/slosh/jigl │   │  CORE                               │
│  particles.js GPU частицы        │   │  config.js  схема/дефолты/палитры   │
│  widgets/*    10 3D-виджетов     │   │  codec.js   deflate-raw+base64url   │
│  registry.js  реестр + схемы     │   │  queue.js   LRU дедуп/приоритет     │
└──────────────────────────────────┘   │  bus.js · storage.js · format.js    │
                                       └─────────────────────────────────────┘
```

---

## 2.3. Сквозной поток данных (Live OBS)

```
[Браузер стримера: index.html]
  1. Настройка 3D-виджета, стиля, палитры, режима и подписей
  2. (Опционально) Подключение DA:
     → donationalerts.com/oauth/authorize?response_type=token&state=<csrf>
     → auth.html#access_token=... → проверка CSRF state → sessionStorage
  3. Нажатие «Готово» → codec.encode(config) → готовый OBS URL:
     https://<user>.github.io/<repo>/widget.html#c=<compressed>&k=<token>

[OBS Browser Source: widget.html]
  1. codec.decode(location.hash) → config + token
  2. engine.init(canvas, quality) → WebGL2, HDR PMREM studio, post-processor
  3. registry.createWidget(config.widget, ctx, config) → 3D-сцена
  4. source.start(config, token):
     ├─ GET /api/v1/user/oauth  (через relay или direct) → { id, socket_connection_token }
     ├─ WS connect wss://centrifugo.donationalerts.com/connection/websocket → client UUID
     ├─ POST /api/v1/centrifuge/subscribe { channels, client } → channel tokens
     ├─ WS subscribe $alerts:donation_<id> (+ $goals:goal_<id> в режиме goal)
     └─ publication → normalize → queue.push(donation)
                                    ├─ LRU-дедупликация по id
                                    ├─ фильтр minAmount / currency
                                    └─ выдача с приоритетом и схлопыванием серии
                                         │
                                         ▼
           widget.donate(evt, power) + widget.setLevel(lvl) + labels.show(evt)
                                         │
                                         ▼
            engine RAF → HDR MSAA RT → alpha-preserving bloom + style → OBS canvas
```

---

## 2.4. Схема конфигурации и компактный кодек

```jsonc
{
  "v": 1,
  "widget": "potion",             // potion | apple | honey | hourglass | slime | flame | cloud | crystal | cauldron | snowglobe
  "style": "cinematic",           // cinematic | pixel | toon | ps1 | neon | clay
  "quality": "high",              // low | medium | high
  "mode": "alert",                // alert | goal | session
  "palette": {
    "liquid": "#7b2ff7",
    "glow": "#d4a5ff",
    "glass": "#e8f6ff",
    "accent": "#ffd166"
  },
  "params": {                     // специфичны для выбранного виджета (из registry schema)
    "fill": 0.42,
    "wobble": 0.72,
    "bubbles": 0.75
  },
  "fx": {
    "bloom": 0.8,
    "pixelScale": 6,
    "outline": 0.45,
    "dither": 0.45,
    "shake": 0.55
  },
  "labels": {
    "show": true,
    "name": true,
    "amount": true,
    "message": true,
    "font": "auto",               // auto | modern | pixel | fantasy
    "scale": 1.0,
    "position": "bottom"          // bottom | top
  },
  "behavior": {
    "duration": 6,
    "minAmount": 0,
    "currency": "any",
    "goalTarget": 10000,
    "goalTitle": "Сбор цели",
    "idle": true,
    "hideWhenIdle": false
  },
  "source": {
    "kind": "demo",               // demo | da
    "relay": "",
    "clientId": ""
  }
}
```

**Кодек (`core/codec.js`):**
- Перед сжатием сохраняет только отличия от дефолтов (дифф-кодирование), что уменьшает payload в 2–3 раза.
- Сжимает через нативный `CompressionStream('deflate-raw')` → `base64url` с префиксом `z.` (фолбэк `j.` без сжатия для старых движков).
- Итоговый `#c=...` обычно занимает **150–380 символов**.
- Токен передаётся отдельным параметром `&k=...` исключительно в `#hash`.

---

## 2.5. Alpha-Preserving HDR Рендер-пайплайн

```
[1] Scene Render → MSAA WebGLRenderTarget (HalfFloatType, clear RGBA = 0,0,0,0)
      • Opaque / Inner Liquid (transparent: false, Beer-Lambert + GLSL discard)
      • Transmissive Glass (MeshPhysicalMaterial: transmission + IOR + clearcoat + Fresnel alpha hook)
      • Volumetric Raymarch (Flame / Cloud, premultiplied alpha blending)
      • Additive Particles (sparks, bubbles, splashes, stars)
[2] Bright-Pass Shader → ½ res HalfFloat RT (soft-knee threshold)
[3] 3-Level Separable Gaussian Blur Pyramid (½ → ¼ → ⅛)
[4] Final Style & Composite Shader → Transparent WebGL Canvas (premultipliedAlpha: true)
      • Mode 0 (cinematic): HDR + Bloom + ACES Filmic
      • Mode 1 (pixel):     Low-res pixel grid + Bayer 4×4 dither + palette quantization + Sobel alpha outline
      • Mode 2 (toon):      4-band luminance cel shading + vibrant saturation + Sobel outline
      • Mode 3 (ps1):       Low-res grid + 5-bit RGB truncation + ordered dithering + subtle object-masked scanlines
      • Mode 4 (neon):      Boosted HDR bloom + chromatic highlight fringe + electric contrast
      • Mode 5 (clay):      Soft matte tone roll-off + warm studio pastel finish
      • Alpha Preservation: outA = clamp(effA + bloomA * (1.0 - effA), 0.0, 1.0)
                            gl_FragColor = vec4(tonemappedSRGB * outA, outA)
```

---

## 2.6. Контракт 3D-виджета

```js
export default {
  id: 'potion',
  title: 'Волшебное зелье',
  hint: 'Длинная алхимическая склянка со светящейся плещущейся жидкостью',
  tags: ['стекло', 'жидкость', 'магия'],
  defaultPalette: { liquid: '#7b2ff7', glow: '#d8b4ff', glass: '#e6f5ff', accent: '#ffd166' },
  schema: {
    fill: { type: 'range', min: 0.08, max: 0.92, step: 0.01, label: 'Базовый уровень', def: 0.42 },
    // ...
  },
  create(ctx, cfg) {
    // ctx: { THREE, materials, liquid, particles, volume, physics, profiles, quality, camera }
    return {
      object3d,                   // THREE.Group корень виджета
      update(dt, t) {},           // покадровая физика, шейдеры, idle-анимация
      donate(evt, power) {},      // импульс реакции на донат (power ∈ [0.15 .. 2.0])
      setLevel(v) {},             // установка целевого уровня [0 .. 1] (goal/session)
      applyConfig(cfg) {},        // живое обновление цветов/параметров без пересоздания
      dispose() {}                // освобождение геометрий, материалов и текстур
    };
  }
};
```

---

## 2.7. Каталог 10 3D-виджетов

| ID | Название | Технологии и физика | Реакция на донат |
|---|---|---|---|
| `potion` | Волшебное зелье | Профиль длинной склянки, transmission-стекло, пробка/воск, GLSL-жидкость с мениском и вихрями, пузырьки | Мощный плеск, вспышка эликсира, залп пузырьков, подскок пробки |
| `apple` | Стеклянное яблоко | Скульптурный яблочный профиль с углублениями, черенок и стеклянный лист, вязкий сироп с Beer-Lambert глубиной | Тягучая волна сиропа, подъём уровня, капли по внутренним стенкам |
| `honey` | Банка мёда | Ребристая толстостенная банка, деревянная ложка для мёда, сверхвязкий янтарный мёд | Тяжёлая медовая волна, стекающая янтарная струя, золотые блики |
| `hourglass` | Песочные часы | Латунная рама с колоннами, двойная стеклянная колба, конусы песка, поток песчинок | Плавный переворот на 180° и золотой всплеск потока песка |
| `slime` | Упругий слайм | Гелевый `transmission` + вершинная деформация сферическими гармониками `l=2,3`, ядро, опциональные глазки | Упругий прыжок squash&stretch, желеобразная дрожь, брызги капель |
| `flame` | Пламя в жаровне | Орнаментальная бронзовая жаровня, тлеющие угли, 3D raymarch FBM-огонь с чёрнотельной палитрой | Столб раскалённого пламени, вихрь искр, вспышка света |
| `cloud` | Пушистое облако | 3D raymarch кучевого облака + light-march самозатенение + серебристый rim | Пушистое расширение «puff!», радужное сияние, дождь из золотых звёзд |
| `crystal` | Кристалл-сердце | Фасеточный кластер кристаллов, `dispersion` + `iridescence`, пульсирующее ядро, орбитальные осколки | Резонансный импульс, ускорение вихря осколков, призматическая вспышка |
| `cauldron` | Котёл алхимика | Чугунный котёл с процедурным рельефом, пылающий очаг, кипящее зелье и пар | Бурление и выброс светящейся пены, вспышка варева и искр |
| `snowglobe` | Снежный шар | Сферическая линза на резной деревянно-латунной подставке, мини-диорама, 3D-снежинки | Энергичная встряска шара, сияющий снежный вихрь внутри |

---

## 2.8. Бюджет производительности и авто-деградация

| Пресет | Макс. DPR | MSAA | Шаги Raymarch | Transmission Scale | Bloom уровней |
|---|---|---|---|---|---|
| `low` | `1.0` | 0 | 18 | `0.35` | 2 (½, ¼) |
| `medium` | `1.5` | 2 | 30 | `0.60` | 3 (½, ¼, ⅛) |
| `high` | `2.0` | 4 | 48 | `1.00` | 3 (½, ¼, ⅛) |

Встроенный монитор кадров (`engine.js`): если скользящий средний FPS держится `< 38` в течение 3 секунд, движок плавно снижает масштаб рендера (не ниже `0.7×`) и шаги raymarch; при стабильных `> 56 FPS` возвращает качество назад. Диагностику можно включить параметром `?debug=1` в URL.

---

## 2.9. Модель безопасности

- Никакого `client_secret` в коде и репозитории.
- CSRF-защита `state` через `crypto.getRandomValues` в `oauth.js` и `auth.html`.
- Токен хранится в `sessionStorage` конфигуратора и в `#hash` OBS-ссылки (никогда в `?query`).
- В `worker/da-relay.js` разрешены строго 3 пути DonationAlerts API, логирование токенов и тел ответов отсутствует.
- Кнопка «Забыть токен» мгновенно очищает хранилище браузера; ссылка для отзыва приложения ведёт напрямую в кабинет DA.
