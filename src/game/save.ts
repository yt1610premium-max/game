/**
 * ══════════════════════════════════════════════════════════
 * BLACK HOLE CITY — Save Manager
 * ══════════════════════════════════════════════════════════
 * 
 * Handles reading/writing player progress to localStorage.
 * Manages coins, equipped skin, owned skins, and best score.
 */

import type { SaveData } from './types';

const KEYS = {
  COINS: 'bhc_coins',
  SKIN: 'bhc_skin',
  SKINS: 'bhc_skins',
  BEST: 'bhc_best',
};

/** Load saved data from localStorage */
export function loadSave(): SaveData {
  return {
    coins: +(localStorage.getItem(KEYS.COINS) || 0),
    skin: localStorage.getItem(KEYS.SKIN) || 'default',
    owned: JSON.parse(localStorage.getItem(KEYS.SKINS) || '["default"]'),
  };
}

/** Persist save data to localStorage */
export function persistSave(save: SaveData): void {
  localStorage.setItem(KEYS.COINS, String(save.coins));
  localStorage.setItem(KEYS.SKIN, save.skin);
  localStorage.setItem(KEYS.SKINS, JSON.stringify(save.owned));
}

/** Get best score */
export function getBestScore(): number {
  return +(localStorage.getItem(KEYS.BEST) || 0);
}

/** Set best score */
export function setBestScore(score: number): void {
  localStorage.setItem(KEYS.BEST, String(score));
}
