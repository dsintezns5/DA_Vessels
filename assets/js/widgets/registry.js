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

/**
 * Single source of truth for all 10 3D DonationAlerts widgets.
 * Configurator gallery, auto-generated schema controls, URL codec, and OBS overlay
 * all consume this registry directly.
 */
export const WIDGETS = [
  {
    id: 'potion',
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
];

export const WIDGET_MAP = Object.fromEntries(WIDGETS.map((w) => [w.id, w]));

export function getWidgetMeta(id) {
  return WIDGET_MAP[id] || WIDGETS[0];
}
