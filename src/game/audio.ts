/**
 * ══════════════════════════════════════════════════════════
 * BLACK HOLE CITY — Audio Manager
 * ══════════════════════════════════════════════════════════
 * 
 * Procedural audio system using Web Audio API.
 * Generates all sound effects programmatically —
 * no external audio files needed.
 */

let actx: AudioContext | null = null;

/** Get or create the shared AudioContext */
function getCtx(): AudioContext {
  if (!actx) {
    actx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  return actx;
}

// ── Cooldown tracking (prevent overlapping sounds) ───────
const _sndCd: Record<string, number> = {};

function canPlay(key: string, minMs = 70): boolean {
  const now = Date.now();
  if (_sndCd[key] && now - _sndCd[key] < minMs) return false;
  _sndCd[key] = now;
  return true;
}

/** Play a basic tone with frequency decay */
function tone(f: number, type: OscillatorType, d: number, v = 0.14) {
  try {
    const c = getCtx();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(f * 0.5, c.currentTime + d);
    g.gain.setValueAtTime(v, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + d);
    o.connect(g);
    g.connect(c.destination);
    o.start();
    o.stop(c.currentTime + d);
  } catch (e) { /* silent fail */ }
}

// ── Sound Effects ────────────────────────────────────────

export function playEat() {
  if (!canPlay('eat', 55)) return;
  try {
    const c = getCtx();
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(420, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(90, c.currentTime + 0.11);
    g.gain.setValueAtTime(0.18, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.13);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.13);

    const o2 = c.createOscillator(), g2 = c.createGain();
    o2.type = 'sawtooth';
    o2.frequency.setValueAtTime(280, c.currentTime + 0.02);
    o2.frequency.exponentialRampToValueAtTime(60, c.currentTime + 0.09);
    g2.gain.setValueAtTime(0.10, c.currentTime + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.10);
    o2.connect(g2); g2.connect(c.destination); o2.start(c.currentTime + 0.02); o2.stop(c.currentTime + 0.10);
  } catch (e) { /* silent */ }
}

export function playBigEat() {
  if (!canPlay('bigeat', 100)) return;
  try {
    const c = getCtx();
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(28, c.currentTime + 0.28);
    g.gain.setValueAtTime(0.38, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.30);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.30);

    const o2 = c.createOscillator(), g2 = c.createGain();
    o2.type = 'sawtooth';
    o2.frequency.setValueAtTime(320, c.currentTime);
    o2.frequency.exponentialRampToValueAtTime(55, c.currentTime + 0.22);
    g2.gain.setValueAtTime(0.22, c.currentTime);
    g2.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.24);
    o2.connect(g2); g2.connect(c.destination); o2.start(); o2.stop(c.currentTime + 0.24);

    const o3 = c.createOscillator(), g3 = c.createGain();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(900, c.currentTime + 0.04);
    o3.frequency.exponentialRampToValueAtTime(120, c.currentTime + 0.18);
    g3.gain.setValueAtTime(0.13, c.currentTime + 0.04);
    g3.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.20);
    o3.connect(g3); g3.connect(c.destination); o3.start(c.currentTime + 0.04); o3.stop(c.currentTime + 0.20);
  } catch (e) { /* silent */ }
}

export function playLevel() {
  tone(440, 'sine', 0.18, 0.17);
  setTimeout(() => tone(660, 'sine', 0.2, 0.19), 120);
  setTimeout(() => tone(880, 'sine', 0.28, 0.22), 260);
}

export function playBoost() {
  if (!canPlay('boost', 500)) return;
  tone(340, 'square', 0.07, 0.11);
  setTimeout(() => tone(510, 'square', 0.08, 0.11), 55);
  setTimeout(() => tone(680, 'square', 0.1, 0.1), 110);
}

export function playMagnet() {
  if (!canPlay('magnet', 500)) return;
  tone(270, 'sine', 0.14, 0.10);
  setTimeout(() => tone(405, 'sine', 0.18, 0.12), 85);
  setTimeout(() => tone(540, 'sine', 0.12, 0.08), 180);
}

export function playFrenzy() {
  tone(220, 'sine', 0.1, 0.17);
  setTimeout(() => tone(330, 'sine', 0.1, 0.18), 85);
  setTimeout(() => tone(440, 'sine', 0.14, 0.2), 170);
  setTimeout(() => tone(660, 'sine', 0.22, 0.22), 260);
}

export function playBoostExpiry() {
  try {
    const c = getCtx(), o = c.createOscillator(), g = c.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(180, c.currentTime);
    o.frequency.linearRampToValueAtTime(80, c.currentTime + 0.18);
    g.gain.setValueAtTime(0.09, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.22);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.22);
  } catch (e) { /* silent */ }
}

export function playMagnetExpiry() {
  try {
    const c = getCtx();
    [440, 330, 220].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, c.currentTime + i * 0.07);
      o.frequency.exponentialRampToValueAtTime(f * 0.3, c.currentTime + i * 0.07 + 0.18);
      g.gain.setValueAtTime(0.08, c.currentTime + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + i * 0.07 + 0.2);
      o.connect(g); g.connect(c.destination);
      o.start(c.currentTime + i * 0.07);
      o.stop(c.currentTime + i * 0.07 + 0.2);
    });
  } catch (e) { /* silent */ }
}

export function playFrenzyExpiry() {
  try {
    const c = getCtx();
    [660, 495, 330].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t0 = c.currentTime + i * 0.09;
      g.gain.setValueAtTime(0.1, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + 0.16);
    });
  } catch (e) { /* silent */ }
}

// ── Background Music ─────────────────────────────────────

let _bgHandle: ReturnType<typeof setTimeout> | null = null;

export function startBGMusic(isRunning: () => boolean) {
  if (_bgHandle) return;
  _scheduleBGLoop(isRunning);
}

export function stopBGMusic() {
  if (_bgHandle) {
    clearTimeout(_bgHandle);
    _bgHandle = null;
  }
}

function _scheduleBGLoop(isRunning: () => boolean) {
  try {
    const c = getCtx();
    const seq = [55, 49, 52, 55, 58, 52, 49, 55];
    const step = 0.48, dur = 0.36;

    seq.forEach((freq, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle';
      o.frequency.value = freq;
      const t0 = c.currentTime + i * step;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.072, t0 + 0.06);
      g.gain.linearRampToValueAtTime(0, t0 + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + dur);
    });

    [0, 1].forEach(beat => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.value = 440 + beat * 110;
      const t0 = c.currentTime + beat * step * 4;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.030, t0 + 0.1);
      g.gain.linearRampToValueAtTime(0, t0 + 0.8);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + 1.2);
    });

    const loopMs = seq.length * step * 1000 + 200;
    _bgHandle = setTimeout(() => {
      _bgHandle = null;
      if (isRunning()) _scheduleBGLoop(isRunning);
    }, loopMs);
  } catch (e) { /* silent */ }
}

/** Trigger haptic feedback on mobile */
export function haptic(pattern: number | number[]) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) { /* silent */ }
}
