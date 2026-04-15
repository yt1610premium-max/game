/**
 * ══════════════════════════════════════════════════════════
 * BLACK HOLE CITY — Game Constants
 * ══════════════════════════════════════════════════════════
 * 
 * Central configuration for world dimensions, physics,
 * gameplay tuning, and visual parameters.
 */

import type { Skin } from './types';

// ── Mobile Detection ─────────────────────────────────────
export const IS_MOBILE =
  /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ||
  ('ontouchstart' in window && innerWidth < 900);

// ── World Dimensions ─────────────────────────────────────
export const WORLD_SIZE   = 120;
export const ROUND_TIME   = 70;    // seconds for time mode

export const BLOCK_WIDTH  = 26;
export const BLOCK_DEPTH  = 22;
export const ROAD_WIDTH   = 12;
export const GRID_COLS    = 4;
export const GRID_ROWS    = 4;

export const CITY_W = GRID_COLS * (BLOCK_WIDTH + ROAD_WIDTH) + ROAD_WIDTH;
export const CITY_H = GRID_ROWS * (BLOCK_DEPTH + ROAD_WIDTH) + ROAD_WIDTH;

// ── Gameplay Config ──────────────────────────────────────
export const CFG = {
  P_SPD: 0.09,
  P_DRAG: 0.86,
  AI_SPD: 0.044,
  AI_DRG: 0.83,
  BOOST_SPD: 0.15,
  BOOST_DUR: 4,
  BOOST_CD: 6,
  MAG_DUR: 5,
  MAG_CD: 8,
  FREN_DUR: 8,
  FREN_CD: 12,
  LVL_R: [0, 1.5, 2.8, 4.2, 6, 8, 10.5, 13.5, 17, 21, 24, 26],
  ABSORB_MIN_SIZE: 0.9,
  MAX_ABSORBING: IS_MOBILE ? 8 : 14,
  MAX_PARTICLES: IS_MOBILE ? 80 : 180,
};

// ── AI Names & Colors ────────────────────────────────────
export const AI_NAMES = [
  'Arjun', 'Vikram', 'Riya', 'Kabir',
  'Priya', 'Rohit', 'Ananya', 'Siddharth',
];

export const AI_CSS = [
  '#ff5722', '#9c27b0', '#fdd835', '#00bcd4',
  '#e91e63', '#4caf50', '#ff9800', '#03a9f4',
];

export const AI_HEX = [
  0xff5722, 0x9c27b0, 0xfdd835, 0x00bcd4,
  0xe91e63, 0x4caf50, 0xff9800, 0x03a9f4,
];

// ── Skins ────────────────────────────────────────────────
export const SKINS: Skin[] = [
  { id: 'default', name: 'Pink',   price: 0,   hex: 0xff1493, css: '#ff1493' },
  { id: 'neon',    name: 'Neon',   price: 150, hex: 0x00ff88, css: '#00ff88' },
  { id: 'galaxy',  name: 'Galaxy', price: 300, hex: 0x9b59ff, css: '#9b59ff' },
  { id: 'fire',    name: 'Fire',   price: 500, hex: 0xff5500, css: '#ff5500' },
  { id: 'ice',     name: 'Ice',    price: 400, hex: 0x00eeff, css: '#00eeff' },
  { id: 'void',    name: 'Void',   price: 800, hex: 0x660099, css: '#8800ff' },
];

// ── Wave System ──────────────────────────────────────────
export const WAVE_INTERVAL = 45;         // seconds between waves
export const MAX_ENEMIES_ENDLESS = 10;

// ── Building Colors ──────────────────────────────────────
export const BUILDING_COLORS = [
  0x5d7a9a, 0x6b5ea8, 0x8c6e4a, 0xb04535, 0x3d7a5a,
  0x7a4f2a, 0x4a6888, 0x506090, 0x7a5878, 0x4a5a3a,
  0x2e5e7a, 0x7a3a2a, 0x556b2f, 0x8b4513, 0x4682b4,
];

export const ROOF_COLORS = [
  0x1a1a1a, 0x141420, 0x201400, 0x060e06, 0x1a1510,
];

export const ACCENT_COLORS = [
  0x00eeff, 0xff3366, 0xffd200, 0x00ff88,
  0xff6600, 0xff00ff, 0x44ffaa,
];

export const CAR_COLORS = [
  0xe53935, 0x1e88e5, 0xfdd835, 0x43a047, 0xce93d8,
  0xff7043, 0x00acc1, 0xff8f00, 0x5e35b1, 0xe64a19,
];

export const SKIN_TONES = [0xffccaa, 0xd4a574, 0x8d5524, 0xffddbb];
