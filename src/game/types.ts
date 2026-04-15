/**
 * ══════════════════════════════════════════════════════════
 * BLACK HOLE CITY — Type Definitions
 * ══════════════════════════════════════════════════════════
 * 
 * All TypeScript interfaces and types used across
 * the game engine and React components.
 */

/** Game mode options */
export type GameMode = 'time' | 'freeplay' | 'battle';

/** Difficulty levels */
export type Difficulty = 'easy' | 'normal' | 'hard';

/** Skin definition for the hole customization shop */
export interface Skin {
  id: string;
  name: string;
  price: number;
  hex: number;
  css: string;
  owned?: boolean;
}

/** Player save data stored in localStorage */
export interface SaveData {
  coins: number;
  skin: string;
  owned: string[];
}

/** Stats shown on end/death screens */
export interface GameStats {
  score: number;
  rank: number;
  level: number;
  eaten: number;
  isNewBest: boolean;
  bestScore: number;
}

/** Leaderboard entry */
export interface LeaderboardEntry {
  name: string;
  score: number;
  me: boolean;
  css?: string;
}

/** Callback interface for engine → React communication */
export interface GameCallbacks {
  onScoreUpdate?: (score: number, coins: number) => void;
  onTimerUpdate?: (timeLeft: number) => void;
  onLevelUp?: (level: number) => void;
  onDeath?: (killerName: string | null, stats: GameStats) => void;
  onGameEnd?: (title: string, stats: GameStats, leaderboard: LeaderboardEntry[]) => void;
  onToast?: (message: string) => void;
}
