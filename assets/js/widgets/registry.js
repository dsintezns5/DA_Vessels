import {
  createPotionWidget,
  createAppleWidget,
  createHoneyWidget,
  createHourglassWidget,
  createSnowglobeWidget,
} from './vessel.js';
import { createSlimeWidget } from './slime.js';
import { createFlameWidget } from './flame.js';
import { createCloudWidget } from './cloud.js';
import { createCrystalWidget } from './crystal.js';
import { createCauldronWidget } from './cauldron.js';
import {
  createPlasmaWidget,
  createBlackholeWidget,
  createReactorWidget,
  createDiceWidget,
} from './scifi.js';
import {
  createLavaLampWidget,
  createCocoaWidget,
  createSakuraWidget,
  createCoinJarWidget,
} from './cozy.js';
import {
  createHeartWidget,
  createLanternWidget,
  createDragonEggWidget,
} from './fantasy.js';
import { createPearlWidget } from './pearl.js';
import { createAnemoneWidget } from './anemone.js';
import { createJellyWidget } from './jelly.js';
import { createDigits67Widget } from './numbers.js';
import { createCatWidget } from './cat.js';
import { createTokyoWidget } from './tokyo.js';

export const WIDGET_CATEGORIES = [
  { id: 'all', label: 'Все формы' },
  { id: 'fantasy', label: 'Магия и фэнтези' },
  { id: 'cozy', label: 'Уют и IRL' },
  { id: 'scifi', label: 'Sci-Fi и игры' },
  { id: 'ocean', label: 'Океан и глубина' },
];

/**
 * Single source of truth for all 24 3D DonationAlerts widgets.
 * Configurator gallery, auto-generated schema controls, URL codec, and OBS overlay
 * all consume this registry directly.
 */
export const WIDGETS = [
  {
    id: 'potion',
    category: 'fantasy',
    icon: '🧪',
    title: 'Волшебное зелье',
    hint: 'Длинная алхимическая склянка, в которой плещется светящийся эликсир с пузырьками',
    tags: ['стекло', 'жидкость', 'магия'],
    defaultPalette: { liquid: '#7c3aed', glow: '#d8b4fe', glass: '#e6f5ff', accent: '#ffd166' },
    schema: {
      fill: { type: 'range', min: 0.1, max: 0.9, step: 0.01, label: 'Уровень зелья', def: 0.48 },
      wobble: { type: 'range', min: 0.15, max: 1.0, step: 0.01, label: 'Подвижность плеска', def: 0.78 },
      bubbles: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Пузырьки', def: 0.75 },
      magic: { type: 'range', min: 0.0, max: 1.2, step: 0.01, label: 'Магические вихри', def: 0.92 },
      cork: { type: 'toggle', label: 'Пробка на горлышке', def: true },
    },
    create: createPotionWidget,
  },
  {
    id: 'apple',
    category: 'cozy',
    icon: '🍎',
    title: 'Стеклянное яблоко',
    hint: 'Хрустальный сосуд в форме яблока с густым сияющим сиропом и стеклянным листком',
    tags: ['стекло', 'сироп', 'блеск'],
    defaultPalette: { liquid: '#d91e36', glow: '#ff6b8b', glass: '#fff2f4', accent: '#34d399' },
    schema: {
      fill: { type: 'range', min: 0.1, max: 0.9, step: 0.01, label: 'Уровень сиропа', def: 0.54 },
      viscosity: { type: 'range', min: 0.2, max: 0.95, step: 0.01, label: 'Густота сиропа', def: 0.65 },
      bubbles: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Пузырьки воздуха', def: 0.55 },
    },
    create: createAppleWidget,
  },
  {
    id: 'honey',
    category: 'cozy',
    icon: '🍯',
    title: 'Банка мёда',
    hint: 'Толстостенная банка с янтарным вязким мёдом, деревянной ложкой и стекающей каплей',
    tags: ['стекло', 'вязкость', 'уют'],
    defaultPalette: { liquid: '#d97706', glow: '#fcd34d', glass: '#fffbeb', accent: '#fef08a' },
    schema: {
      fill: { type: 'range', min: 0.12, max: 0.9, step: 0.01, label: 'Уровень мёда', def: 0.58 },
      viscosity: { type: 'range', min: 0.45, max: 0.98, step: 0.01, label: 'Вязкость мёда', def: 0.86 },
      dipper: { type: 'toggle', label: 'Деревянная ложка и струя', def: true },
    },
    create: createHoneyWidget,
  },
  {
    id: 'slime',
    category: 'fantasy',
    icon: '🫧',
    title: 'Упругий слайм',
    hint: 'Прозрачный гелевый комочек с желеобразной физикой, светящимся ядром и отскоком',
    tags: ['упругость', 'гель', 'милота'],
    defaultPalette: { liquid: '#10b981', glow: '#6ee7b7', glass: '#ecfdf5', accent: '#fde047' },
    schema: {
      elasticity: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Упругость джигла', def: 0.82 },
      size: { type: 'range', min: 0.1, max: 1.0, step: 0.01, label: 'Базовый размер', def: 0.52 },
      eyes: { type: 'toggle', label: 'Милые глазки', def: true },
    },
    create: createSlimeWidget,
  },
  {
    id: 'flame',
    category: 'fantasy',
    icon: '🔥',
    title: 'Пламя в жаровне',
    hint: 'Объёмный raymarch-огонь над бронзовой жаровней с тлеющими углями и вихрем искр',
    tags: ['пламя', 'объём', 'искры'],
    defaultPalette: { liquid: '#f97316', glow: '#fef08a', glass: '#fff7ed', accent: '#dc2626' },
    schema: {
      height: { type: 'range', min: 0.3, max: 1.0, step: 0.01, label: 'Высота пламени', def: 0.72 },
      turbulence: { type: 'range', min: 0.2, max: 1.2, step: 0.01, label: 'Турбулентность', def: 0.78 },
      intensity: { type: 'range', min: 0.5, max: 1.6, step: 0.01, label: 'Яркость жара', def: 1.05 },
      sparks: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Искры', def: 0.75 },
    },
    create: createFlameWidget,
  },
  {
    id: 'cloud',
    category: 'cozy',
    icon: '☁️',
    title: 'Пушистое облако',
    hint: 'Объёмное воздушное кучевое облако с самозатенением, радужным сиянием и дождём звёзд',
    tags: ['пушистость', 'воздух', 'мечта'],
    defaultPalette: { liquid: '#818cf8', glow: '#fde68a', glass: '#f8fafc', accent: '#f472b6' },
    schema: {
      fluffiness: { type: 'range', min: 0.3, max: 1.0, step: 0.01, label: 'Пушистость', def: 0.8 },
      fill: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Пышность облака', def: 0.58 },
      rain: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Звёздный дождик', def: 0.62 },
      celestial: { type: 'toggle', label: 'Орбитальные звёздочки', def: true },
    },
    create: createCloudWidget,
  },
  {
    id: 'crystal',
    category: 'fantasy',
    icon: '💎',
    title: 'Кристалл-сердце',
    hint: 'Кластер граней с дисперсией, переливами, пульсирующим ядром и орбитой осколков',
    tags: ['блеск', 'дисперсия', 'магия'],
    defaultPalette: { liquid: '#0ea5e9', glow: '#a5f3fc', glass: '#f0f9ff', accent: '#c084fc' },
    schema: {
      spin: { type: 'range', min: 0.0, max: 1.4, step: 0.01, label: 'Скорость вращения', def: 0.55 },
      shards: { type: 'toggle', label: 'Орбитальные осколки', def: true },
    },
    create: createCrystalWidget,
  },
  {
    id: 'hourglass',
    category: 'fantasy',
    icon: '⏳',
    title: 'Песочные часы',
    hint: 'Латунная рама и двойная колба со сверкающим песком — переворачиваются при донате',
    tags: ['стекло', 'золото', 'время'],
    defaultPalette: { liquid: '#f59e0b', glow: '#fef08a', glass: '#f0f9ff', accent: '#eab308' },
    schema: {
      fill: { type: 'range', min: 0.1, max: 0.9, step: 0.01, label: 'Заполнение', def: 0.5 },
      flowSpeed: { type: 'range', min: 0.1, max: 1.0, step: 0.01, label: 'Скорость песка', def: 0.52 },
      flipOnDonate: { type: 'toggle', label: 'Переворот при донате', def: true },
    },
    create: createHourglassWidget,
  },
  {
    id: 'cauldron',
    category: 'fantasy',
    icon: '🪄',
    title: 'Котёл алхимика',
    hint: 'Чугунный котёл со светящимися рунами, кипящим варевом, пузырями и волшебным паром',
    tags: ['металл', 'пар', 'алхимия'],
    defaultPalette: { liquid: '#059669', glow: '#6ee7b7', glass: '#ecfdf5', accent: '#fde047' },
    schema: {
      boil: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Интенсивность кипения', def: 0.74 },
      steam: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Волшебный пар', def: 0.72 },
    },
    create: createCauldronWidget,
  },
  {
    id: 'snowglobe',
    category: 'cozy',
    icon: '❄️',
    title: 'Снежный шар',
    hint: 'Хрустальный шар на резной подставке с мини-диорамой и вихрем снежинок при встряске',
    tags: ['стекло', 'снег', 'уют'],
    defaultPalette: { liquid: '#0d9488', glow: '#bae6fd', glass: '#f0f9ff', accent: '#fde047' },
    schema: {
      snow: { type: 'range', min: 0.15, max: 1.0, step: 0.01, label: 'Интенсивность снега', def: 0.65 },
    },
    create: createSnowglobeWidget,
  },

  /* ==================== NEW: SCI-FI & GAMING (4) ==================== */
  {
    id: 'plasma',
    category: 'scifi',
    icon: '⚡',
    title: 'Плазменный шар',
    hint: 'Стеклянная сфера Теслы с живыми 3D-молниями от электрода к стенкам и вспышкой при донате',
    tags: ['молнии', 'стекло', 'sci-fi'],
    defaultPalette: { liquid: '#7c3aed', glow: '#e879f9', glass: '#eef2ff', accent: '#38bdf8' },
    schema: {
      bolts: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Количество разрядов', def: 0.8 },
      energy: { type: 'range', min: 0.2, max: 1.2, step: 0.01, label: 'Энергия плазмы', def: 0.78 },
      base: { type: 'toggle', label: 'Подставка-генератор', def: true },
    },
    create: createPlasmaWidget,
  },
  {
    id: 'blackhole',
    category: 'scifi',
    icon: '🌌',
    title: 'Чёрная дыра',
    hint: 'Горизонт событий, раскалённый аккреционный диск, фотонное кольцо и релятивистские джеты',
    tags: ['космос', 'гравитация', 'эффект'],
    defaultPalette: { liquid: '#f97316', glow: '#fef08a', glass: '#f8fafc', accent: '#a855f7' },
    schema: {
      spin: { type: 'range', min: 0.1, max: 1.4, step: 0.01, label: 'Скорость вихря', def: 0.72 },
      disk: { type: 'range', min: 0.3, max: 1.2, step: 0.01, label: 'Яркость диска', def: 0.8 },
      jets: { type: 'range', min: 0.0, max: 1.2, step: 0.01, label: 'Полярные джеты', def: 0.65 },
    },
    create: createBlackholeWidget,
  },
  {
    id: 'reactor',
    category: 'scifi',
    icon: '💠',
    title: 'Энергореактор',
    hint: 'Кибер-реактор с медными катушками, гироскопическими кольцами и импульсным плазмо-ядром',
    tags: ['киберпанк', 'техно', 'неон'],
    defaultPalette: { liquid: '#06b6d4', glow: '#a5f3fc', glass: '#ecfeff', accent: '#f59e0b' },
    schema: {
      power: { type: 'range', min: 0.15, max: 1.0, step: 0.01, label: 'Мощность ядра', def: 0.78 },
      spin: { type: 'range', min: 0.1, max: 1.4, step: 0.01, label: 'Вращение гироскопа', def: 0.65 },
      rings: { type: 'toggle', label: 'Внешние орбитальные кольца', def: true },
    },
    create: createReactorWidget,
  },
  {
    id: 'dice',
    category: 'scifi',
    icon: '🎲',
    title: 'Игровой кубик D20',
    hint: 'Хрустально-рунный 20-гранник D&D — подлетает, вращается и вспыхивает критическим броском при донате',
    tags: ['D&D', 'гейминг', 'бросок'],
    defaultPalette: { liquid: '#6366f1', glow: '#c4b5fd', glass: '#eef2ff', accent: '#fbbf24' },
    schema: {
      spin: { type: 'range', min: 0.0, max: 1.4, step: 0.01, label: 'Скорость парения', def: 0.52 },
      shine: { type: 'range', min: 0.1, max: 1.0, step: 0.01, label: 'Глянец граней', def: 0.85 },
      runes: { type: 'range', min: 0.2, max: 1.2, step: 0.01, label: 'Свечение рёбер', def: 0.8 },
    },
    create: createDiceWidget,
  },

  /* ==================== NEW: COZY / IRL / SAVINGS (4) ==================== */
  {
    id: 'lavalamp',
    category: 'cozy',
    icon: '🔮',
    title: 'Ретро Лава-лампа',
    hint: 'Объёмный raymarch-воск с плавным слиянием метаболов внутри стеклянной ретро-колбы',
    tags: ['ретро', 'метаболы', 'уют'],
    defaultPalette: { liquid: '#ec4899', glow: '#fda4af', glass: '#fff1f2', accent: '#fbbf24' },
    schema: {
      blobs: { type: 'range', min: 0.15, max: 1.0, step: 0.01, label: 'Объём лавы', def: 0.65 },
      heat: { type: 'range', min: 0.15, max: 1.2, step: 0.01, label: 'Скорость всплытия', def: 0.65 },
      glow: { type: 'range', min: 0.2, max: 1.4, step: 0.01, label: 'Свечение лампы', def: 0.9 },
    },
    create: createLavaLampWidget,
  },
  {
    id: 'cocoa',
    category: 'cozy',
    icon: '☕',
    title: 'Кружка какао',
    hint: 'Керамическая кружка на блюдце с тёплым какао, прыгающими зефирками и ароматным паром',
    tags: ['уют', 'IRL', 'зефирки'],
    defaultPalette: { liquid: '#5c3317', glow: '#fde68a', glass: '#f5ebe0', accent: '#f59e0b' },
    schema: {
      fill: { type: 'range', min: 0.18, max: 0.96, step: 0.01, label: 'Уровень какао', def: 0.78 },
      marshmallows: { type: 'range', min: 0.0, max: 1.0, step: 0.1, label: 'Количество зефирок', def: 0.8 },
      steam: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Пар над кружкой', def: 0.78 },
    },
    create: createCocoaWidget,
  },
  {
    id: 'sakura',
    category: 'cozy',
    icon: '🌸',
    title: 'Сакура под куполом',
    hint: 'Бонсай цветущей вишни под хрустальным колпаком и 220 кружащихся 3D-лепестков сакуры',
    tags: ['аниме', 'стекло', 'лепестки'],
    defaultPalette: { liquid: '#f472b6', glow: '#fbcfe8', glass: '#fdf2f8', accent: '#fbbf24' },
    schema: {
      petals: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Количество лепестков', def: 0.8 },
      breeze: { type: 'range', min: 0.1, max: 1.2, step: 0.01, label: 'Сила весеннего ветра', def: 0.65 },
      bloom: { type: 'range', min: 0.2, max: 1.2, step: 0.01, label: 'Сияние цветения', def: 0.8 },
    },
    create: createSakuraWidget,
  },
  {
    id: 'coinjar',
    category: 'cozy',
    icon: '🪙',
    title: 'Копилка с монетами',
    hint: 'Стеклянная банка с прорезью, наполняемая стопкой 3D-монет и дождём падающего золота при донате',
    tags: ['цель', 'золото', 'монеты'],
    defaultPalette: { liquid: '#f59e0b', glow: '#fef08a', glass: '#f0f9ff', accent: '#eab308' },
    schema: {
      fill: { type: 'range', min: 0.04, max: 1.0, step: 0.01, label: 'Наполнение копилки', def: 0.56 },
      shine: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Блеск золота', def: 0.85 },
      shower: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Монеток при донате', def: 0.8 },
    },
    create: createCoinJarWidget,
  },
  {
    id: 'cat',
    category: 'cozy',
    icon: '🐱',
    title: 'Котик манэки-нэко',
    hint: 'Фарфоровый котик-манэки-нэко: машет поднятой лапой на донат, колокольчик звенит, ушки подёргиваются',
    tags: ['IRL', 'фарфор', 'талисман'],
    defaultPalette: { liquid: '#dc2626', glow: '#fcd34d', glass: '#f6f2ea', accent: '#eab308' },
    schema: {
      waveSpeed: { type: 'range', min: 0.4, max: 2.5, step: 0.05, label: 'Скорость махания', def: 1.0 },
      collar: { type: 'toggle', label: 'Ошейник с колокольчиком', def: true },
      glow: { type: 'range', min: 0.2, max: 1.2, step: 0.01, label: 'Тёплое свечение', def: 0.7 },
    },
    create: createCatWidget,
  },
  {
    id: 'tokyo',
    category: 'cozy',
    icon: '🚋',
    title: 'Улица Токио',
    hint: 'Диорама Littlest Tokyo с улочкой, домиками и трамвайчиком, что кружит по кольцу; модель Glen Fox, CC Attribution',
    tags: ['город', 'трамвай', 'диорама'],
    defaultPalette: { liquid: '#f59e0b', glow: '#fcd34d', glass: '#2b3242', accent: '#38bdf8' },
    schema: {
      speed: { type: 'range', min: 0.25, max: 2.5, step: 0.05, label: 'Скорость трамвая', def: 1.0 },
      glow: { type: 'range', min: 0.2, max: 1.5, step: 0.01, label: 'Огни города', def: 0.8 },
    },
    create: createTokyoWidget,
  },

  /* ==================== NEW: FANTASY / RPG / MAGIC (3) ==================== */
  {
    id: 'heart',
    category: 'fantasy',
    icon: '❤️',
    title: 'Хрустальное сердце',
    hint: 'Объёмный RPG-сосуд сердца с золотой короной, наполняющимся эликсиром и живым сердцебиением',
    tags: ['RPG', 'любовь', 'пульс'],
    defaultPalette: { liquid: '#e11d48', glow: '#fda4af', glass: '#fff1f2', accent: '#fbbf24' },
    schema: {
      fill: { type: 'range', min: 0.08, max: 0.98, step: 0.01, label: 'Заполнение сердца', def: 0.68 },
      pulse: { type: 'range', min: 0.1, max: 1.2, step: 0.01, label: 'Сила сердцебиения', def: 0.82 },
      crown: { type: 'toggle', label: 'Золотая корона', def: true },
    },
    create: createHeartWidget,
  },
  {
    id: 'lantern',
    category: 'fantasy',
    icon: '🏮',
    title: 'Магический фонарь',
    hint: 'Кованый фэнтези-фонарь с парящим огоньком и роем из 140 мерцающих 3D-светлячков',
    tags: ['уют', 'светлячки', 'фэнтези'],
    defaultPalette: { liquid: '#f59e0b', glow: '#fef08a', glass: '#fffbeb', accent: '#fbbf24' },
    schema: {
      fireflies: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Рой светлячков', def: 0.8 },
      warmth: { type: 'range', min: 0.2, max: 1.2, step: 0.01, label: 'Яркость огонька', def: 0.85 },
      sway: { type: 'range', min: 0.0, max: 1.2, step: 0.01, label: 'Покачивание фонаря', def: 0.65 },
    },
    create: createLanternWidget,
  },
  {
    id: 'dragonegg',
    category: 'fantasy',
    icon: '🐉',
    title: 'Яйцо дракона',
    hint: 'Чешуйчатое яйцо в вулканическом гнезде: при донате и росте цели вспыхивают магмовые трещины',
    tags: ['дракон', 'магма', 'RPG'],
    defaultPalette: { liquid: '#ea580c', glow: '#fef08a', glass: '#4c1d95', accent: '#f59e0b' },
    schema: {
      cracks: { type: 'range', min: 0.08, max: 1.0, step: 0.01, label: 'Свечение трещин', def: 0.62 },
      scales: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Рельеф чешуи', def: 0.85 },
      embers: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Вулканические искры', def: 0.8 },
    },
    create: createDragonEggWidget,
  },
  /* ==================== NEW: OCEAN (3) ==================== */
  {
    id: 'pearl',
    category: 'ocean',
    icon: '🦪',
    title: 'Жемчужина в раковине',
    hint: 'Перламутровая створка с ребристым краем раскрывается, и жемчужина всплывает, освещая всё вокруг',
    tags: ['перламутр', 'жемчуг', 'океан'],
    defaultPalette: { liquid: '#7dd3fc', glow: '#a5f3fc', glass: '#f7f2ff', accent: '#fbbf24' },
    schema: {
      open: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Раскрытие створки', def: 0.55 },
      tint: {
        type: 'select',
        label: 'Оттенок жемчуга',
        def: 'opal',
        options: [
          { value: 'opal', label: 'Опал (из палитры)' },
          { value: 'rose', label: 'Розовый' },
          { value: 'aqua', label: 'Голубой' },
          { value: 'gold', label: 'Золотой' },
        ],
      },
      motes: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Блики и искры', def: 0.7 },
    },
    create: createPearlWidget,
  },
  {
    id: 'anemone',
    category: 'ocean',
    icon: '🪸',
    title: 'Морской анемон',
    hint: 'Светящийся венец из 13 щупалец на каменном основании — колышется и выпускает кольцо пузырьков',
    tags: ['биолюминесценция', 'щупальца', 'океан'],
    defaultPalette: { liquid: '#a855f7', glow: '#5eead4', glass: '#f5d0fe', accent: '#312e5a' },
    schema: {
      glow: { type: 'range', min: 0.1, max: 1.2, step: 0.01, label: 'Яркость свечения', def: 0.8 },
      sway: { type: 'range', min: 0.0, max: 1.2, step: 0.01, label: 'Сила течения', def: 0.7 },
      bubbles: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Пузырьки', def: 0.75 },
    },
    create: createAnemoneWidget,
  },
  {
    id: 'jelly',
    category: 'ocean',
    icon: '🎐',
    title: 'Медуза Морская',
    hint: 'Полупрозрачный купол с упругим сжатием, парящими щупальцами и светящимся планктоном',
    tags: ['упругость', 'стекло', 'глубина'],
    defaultPalette: { liquid: '#22d3ee', glow: '#c4b5fd', glass: '#ecfeff', accent: '#f0abfc' },
    schema: {
      squash: { type: 'range', min: 0.2, max: 1.0, step: 0.01, label: 'Упругость купола', def: 0.72 },
      glow: { type: 'range', min: 0.1, max: 1.2, step: 0.01, label: 'Свечение', def: 0.6 },
      plankton: { type: 'range', min: 0.0, max: 1.0, step: 0.01, label: 'Планктон', def: 0.75 },
    },
    create: createJellyWidget,
  },

  /* ==================== NEW: NUMBER SIGN (1) ==================== */
  {
    id: 'digits67',
    category: 'scifi',
    icon: '🔢',
    title: 'Неоновые цифры 67',
    hint: 'Две 3D-неоновые трубки-цифры качаются как те́тер-те́тер: одна поднимается, другая опускается — скорость качения регулируется',
    tags: ['цифры', 'неон', 'анимация'],
    defaultPalette: { liquid: '#f43f5e', glow: '#fbbf24', glass: '#ffe4e6', accent: '#38bdf8' },
    schema: {
      skin: {
        type: 'select',
        label: 'Скин цифр',
        def: 'neon',
        options: [
          { value: 'neon', label: 'Неон-трубка (гладкая)' },
          { value: 'segments', label: 'Сегментный цифровой' },
          { value: 'chrome', label: 'Экструзия · хром' },
        ],
      },
      rockSpeed: { type: 'range', min: 0.2, max: 3, step: 0.05, label: 'Скорость качения', def: 1.0 },
      rockHeight: { type: 'range', min: 0.05, max: 0.6, step: 0.01, label: 'Высота подъёма', def: 0.28 },
      glow: { type: 'range', min: 0.2, max: 2, step: 0.05, label: 'Свечение неона', def: 1.1 },
    },
    create: createDigits67Widget,
  },
];

export const WIDGET_MAP = Object.fromEntries(WIDGETS.map((w) => [w.id, w]));

export function getWidgetMeta(id) {
  return WIDGET_MAP[id] || WIDGETS[0];
}
