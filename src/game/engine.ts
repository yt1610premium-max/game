/**
 * ══════════════════════════════════════════════════════════
 * BLACK HOLE CITY — Game Engine
 * ══════════════════════════════════════════════════════════
 * 
 * Core Three.js game engine. This module is intentionally
 * kept as a single file because the rendering, physics,
 * AI, and world generation are tightly coupled with
 * Three.js's imperative API.
 * 
 * The engine communicates with React UI via DOM element IDs.
 * React components render the HTML structure, and this
 * engine queries elements by ID to update them.
 * 
 * Architecture:
 *   initEngine(canvas) → sets up Three.js scene
 *   startGame(mode, difficulty) → begins a round
 *   destroyEngine() → cleanup
 * 
 * @see ../components/game/GameContainer.tsx for the React wrapper
 */

// @ts-nocheck
// Engine uses Three.js r128 APIs with dynamic property access
import * as THREE from 'three';
import {
  IS_MOBILE, WORLD_SIZE, ROUND_TIME,
  BLOCK_WIDTH, BLOCK_DEPTH, ROAD_WIDTH,
  GRID_COLS, GRID_ROWS, CITY_W, CITY_H,
  CFG, AI_NAMES, AI_CSS, AI_HEX,
  SKINS, WAVE_INTERVAL, MAX_ENEMIES_ENDLESS,
  BUILDING_COLORS, ROOF_COLORS, ACCENT_COLORS,
  CAR_COLORS, SKIN_TONES,
} from './constants';
import { loadSave, persistSave, getBestScore, setBestScore } from './save';
import {
  playEat, playBigEat, playLevel, playBoost, playMagnet,
  playFrenzy, playBoostExpiry, playMagnetExpiry, playFrenzyExpiry,
  startBGMusic, stopBGMusic, haptic,
} from './audio';

// ── Module State ─────────────────────────────────────────
let renderer, scene, cam, city;
let player, enemies = [], playerScore = 0, playerCoins = 0;
let timeLeft = ROUND_TIME, gameRunning = false, gameMode = 'time', timerInterval;
let _enemyStartRadius = 1.5, gameDifficulty = 'normal';
let _waveNumber = 0, _waveTimer = 0;
let _comboCount = 0, _lastEatTime = 0;
let _bestScore = 0;
let _lastLbHash = '';
let _lastRespawnTime = 0, _respawnIntervalMs = 9000;
let camShakeAmt = 0;
let _boostUsed = false, _magnetUsed = false, _frenzyUsed = false;
const camTarget = new THREE.Vector3();
let swallowables = [];
let _allSWCache = [];
const bldgSW = [], parkSW = [];
const movingCars = [];
const npcs = [];
const absorbingObjs = [];
const pPool = [];
let ghostTimer = 0;
let _animFrame = null;
let _skyDome, _skyGlow, _sunSprite;
const _clouds = [];
const _skyPalette = {
  top: new THREE.Color(0x6dc5ff),
  horizon: new THREE.Color(0xffc98a),
  fog: new THREE.Color(0xc8e8f8),
};

// Road center positions
const ROAD_CX = [];
for (let c = 0; c <= GRID_COLS; c++)
  ROAD_CX.push(-CITY_W / 2 + c * (BLOCK_WIDTH + ROAD_WIDTH) + ROAD_WIDTH / 2);
const ROAD_CZ = [];
for (let r = 0; r <= GRID_ROWS; r++)
  ROAD_CZ.push(-CITY_H / 2 + r * (BLOCK_DEPTH + ROAD_WIDTH) + ROAD_WIDTH / 2);
const BLOCK_ORIGINS = [];
for (let r = 0; r < GRID_ROWS; r++)
  for (let c = 0; c < GRID_COLS; c++)
    BLOCK_ORIGINS.push({
      ox: -CITY_W / 2 + ROAD_WIDTH + c * (BLOCK_WIDTH + ROAD_WIDTH),
      oz: -CITY_H / 2 + ROAD_WIDTH + r * (BLOCK_DEPTH + ROAD_WIDTH),
    });

const LANE = 2.0;
const PARK_BLOCK_IDX = new Set();
const _PARK_RC = new Set(['0,1', '1,3', '2,0', '3,2']);

// ── Geometry / Material Cache ────────────────────────────
const _M = {}, _G = {};
const lm = (c, o = {}) => { const k = c + '|' + JSON.stringify(o); return _M[k] || (_M[k] = new THREE.MeshLambertMaterial({ color: c, ...o })); };
const bm = (c, o = {}) => { const k = 'b' + c + '|' + JSON.stringify(o); return _M[k] || (_M[k] = new THREE.MeshBasicMaterial({ color: c, ...o })); };
const sm = (c, o = {}) => { const k = 's' + c + '|' + JSON.stringify(o); return _M[k] || (_M[k] = new THREE.MeshStandardMaterial({ color: c, ...o })); };
const G = {
  box: (w, h, d) => { const k = `B${w}_${h}_${d}`; return _G[k] || (_G[k] = new THREE.BoxGeometry(w, h, d)); },
  cyl: (a, b, h, s = 10) => { const k = `C${a}_${b}_${h}_${s}`; return _G[k] || (_G[k] = new THREE.CylinderGeometry(a, b, h, s)); },
  sph: (r, w = 10, h = 8) => { const k = `S${r}_${w}_${h}`; return _G[k] || (_G[k] = new THREE.SphereGeometry(r, w, h)); },
  ring: (i, o, s = 36) => { const k = `R${i}_${o}_${s}`; return _G[k] || (_G[k] = new THREE.RingGeometry(i, o, s)); },
  circ: (r, s = 44) => { const k = `D${r}_${s}`; return _G[k] || (_G[k] = new THREE.CircleGeometry(r, s)); },
  cone: (r, h, s = 10) => { const k = `K${r}_${h}_${s}`; return _G[k] || (_G[k] = new THREE.ConeGeometry(r, h, s)); },
};

function mk(geo, mat, parent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sh = true) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z); o.rotation.set(rx, ry, rz);
  if (sh) { o.castShadow = true; o.receiveShadow = true; }
  parent.add(o); return o;
}

function mkSW(m, x, z, size, pts, type) {
  m.position.set(x, 0, z); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  return { mesh: m, x, z, size, pts, type, alive: true, _ghost: false, velX: 0, velZ: 0 };
}

// ── DOM Helper ───────────────────────────────────────────
const $ = (id) => document.getElementById(id);

// ══════════════════════════════════════════════════════════
// PUBLIC API
// ══════════════════════════════════════════════════════════

/**
 * Initialize the Three.js engine on the given canvas element.
 * Sets up scene, camera, lights, and builds the city.
 */
export function initEngine(canvas) {
  _bestScore = getBestScore();

  // Renderer
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !IS_MOBILE, powerPreference: 'high-performance' });
  renderer.setPixelRatio(IS_MOBILE ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = !IS_MOBILE;
  if (!IS_MOBILE) renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x87ceeb);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputEncoding = THREE.sRGBEncoding || 3001;

  // Scene
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xc8e8f8, IS_MOBILE ? 0.008 : 0.005);

  // Camera
  cam = new THREE.PerspectiveCamera(52, 1, 0.1, 900);
  cam.position.set(0, 38, 34);
  cam.lookAt(0, 0, 0);

  // Resize
  function onResize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }
  onResize();
  window.addEventListener('resize', onResize);

  // Lights
  scene.add(new THREE.AmbientLight(0xfff8f0, 0.75));
  const sun = new THREE.DirectionalLight(0xfffbee, 2.2);
  sun.position.set(60, 120, 80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -160;
  sc.right = sc.top = 160;
  sc.near = 1;
  sc.far = 700;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x99ccff, 0x557733, 0.9));
  const fill = new THREE.DirectionalLight(0xddeeff, 0.5);
  fill.position.set(-60, 50, -40);
  scene.add(fill);

  buildAtmosphere();

  // City root
  city = new THREE.Group();
  scene.add(city);

  // Build static city
  buildGround();
  buildRoadMarkings();
  buildBlocks();

  // Input
  setupInput();

  // Font preload
  document.fonts.load('bold 26px Orbitron').catch(() => {});

  // Start render loop (renders even when game not running for start screen bg)
  gameLoop();
}

/**
 * Start a new game round.
 */
export function startGame(mode = 'time', difficulty = 'normal') {
  gameMode = mode;
  gameDifficulty = difficulty;
  hideAll();

  CFG.AI_SPD = 0.038; CFG.BOOST_CD = 6; CFG.MAG_CD = 8; CFG.FREN_CD = 12;
  if (difficulty === 'easy') { CFG.AI_SPD = 0.038 * 0.58; _enemyStartRadius = 1.1; _respawnIntervalMs = 9000; }
  else if (difficulty === 'hard') { CFG.AI_SPD = 0.038 * 1.18; _enemyStartRadius = 2.15; _respawnIntervalMs = mode === 'battle' ? Math.round(9000 * 0.76) : 9000; }
  else { _enemyStartRadius = 1.35; _respawnIntervalMs = 9000; }

  _waveNumber = 0; _waveTimer = 0;

  // Cleanup previous
  absorbingObjs.forEach(o => { try { if (o.type === 'building') city.remove(o.mesh); else scene.remove(o.mesh); } catch (e) {} });
  absorbingObjs.length = 0;
  swallowables.forEach(s => { if (s.alive && s.mesh && s.type !== 'building') try { scene.remove(s.mesh); } catch (e) {} });
  swallowables = [];
  movingCars.forEach(c => { if (c.mesh) try { scene.remove(c.mesh); } catch (e) {} }); movingCars.length = 0;
  pPool.forEach(p => { try { scene.remove(p.mesh); } catch (e) {} }); pPool.length = 0;
  npcs.length = 0;
  Array.from(_clipCache.keys()).forEach(restoreClippedObject);

  // Reset buildings
  bldgSW.forEach(b => {
    b.alive = true; b.velX = 0; b.velZ = 0; b._ghost = false;
    b.mesh.position.set(b.x, 0, b.z); b.mesh.scale.setScalar(1); b.mesh.rotation.set(0, 0, 0);
    restoreClippedObject(b);
    if (!city.children.includes(b.mesh)) city.add(b.mesh);
  });
  swallowables.push(...bldgSW);

  parkSW.forEach(b => {
    b.alive = true; b.velX = 0; b.velZ = 0; b._ghost = false;
    b.mesh.position.set(b.x, 0, b.z); b.mesh.scale.setScalar(1); b.mesh.rotation.set(0, 0, 0);
    restoreClippedObject(b);
    if (!scene.children.includes(b.mesh)) scene.add(b.mesh);
  });
  swallowables.push(...parkSW);

  _allSWCache = [...swallowables, ...movingCars];
  spawnStreetObjects(); spawnMovingCars(); spawnNPCs();
  _allSWCache = [...swallowables, ...movingCars];
  initHoles();

  timeLeft = ROUND_TIME; gameRunning = true; camShakeAmt = 0;
  _comboCount = 0; _lastEatTime = 0;
  _boostUsed = false; _magnetUsed = false; _frenzyUsed = false;

  ['btnBoost', 'btnMagnet', 'btnTrail'].forEach(id => {
    const btn = $(id);
    if (!btn) return;
    btn.style.opacity = '1';
    btn.style.pointerEvents = 'auto';
  });
  if ($('btnBoost')?.querySelector('.ability-key')) $('btnBoost').querySelector('.ability-key').textContent = 'Q BOOST';
  if ($('btnMagnet')?.querySelector('.ability-key')) $('btnMagnet').querySelector('.ability-key').textContent = 'E MAGNET';
  if ($('btnTrail')?.querySelector('.ability-key')) $('btnTrail').querySelector('.ability-key').textContent = 'R FRENZY';

  _lastRespawnTime = Date.now(); _lastLbHash = '';

  const hud = $('hud');
  if (hud) hud.style.display = 'block';
  const modeLbl = $('modeLbl');
  if (modeLbl) modeLbl.textContent = mode === 'freeplay' ? 'FREE' : mode.toUpperCase();

  const gHint = $('gHint');
  if (gHint) gHint.style.display = 'none';
  ghostTimer = 0;

  const th = $('touchHint');
  if (th && 'ontouchstart' in window) {
    th.style.display = 'block';
    setTimeout(() => { th.style.display = 'none'; }, 3000);
  }

  stopBGMusic();
  startBGMusic(() => gameRunning);

  clearInterval(timerInterval);
  if (mode === 'time') {
    timerInterval = setInterval(() => {
      if (!gameRunning) return;
      timeLeft--;
      if (timeLeft <= 0) showEnd();
    }, 1000);
  }
}

/** Return to main menu */
export function goMenu() {
  gameRunning = false;
  clearInterval(timerInterval);
  stopBGMusic();
  hideAll();
  const sc = $('scStart');
  if (sc) sc.style.display = 'flex';
}

/** Clean up engine resources */
export function destroyEngine() {
  gameRunning = false;
  clearInterval(timerInterval);
  stopBGMusic();
  if (_animFrame) cancelAnimationFrame(_animFrame);
  if (renderer) renderer.dispose();
}

// Expose for ability button clicks
function disableAbility(btnId, label) {
  const btn = $(btnId);
  if (!btn) return;
  btn.style.opacity = '0.45';
  btn.style.pointerEvents = 'none';
  const key = btn.querySelector('.ability-key');
  if (key) key.textContent = `${label} USED`;
}

export function doBoost() {
  if (!player || !player.alive || !gameRunning) return;
  if (_boostUsed) return;
  if (player.boostCd > 0) return;
  player.boostActive = true;
  player.boostTimer = CFG.BOOST_DUR;
  player.boostCd = CFG.BOOST_CD;
  _boostUsed = true;
  playBoost();
  haptic([30, 15, 30]);
  disableAbility('btnBoost', 'Q');
  const btn = $('btnBoost');
  if (btn) { btn.classList.add('af'); setTimeout(() => btn.classList.remove('af'), 300); }
  showToast('⚡ BOOST activated! One use spent');
}

export function doMagnet() {
  if (!player || !player.alive || !gameRunning) return;
  if (_magnetUsed) return;
  if (player.magnetCd > 0) return;
  player.magnetActive = true;
  player.magnetTimer = CFG.MAG_DUR;
  player.magnetCd = CFG.MAG_CD;
  _magnetUsed = true;
  playMagnet();
  haptic([20, 10, 20, 10, 20]);
  disableAbility('btnMagnet', 'E');
  const btn = $('btnMagnet');
  if (btn) { btn.classList.add('af'); setTimeout(() => btn.classList.remove('af'), 300); }
  showToast('🧲 MAGNET on! One use spent');
}

export function doFrenzy() {
  if (!player || !player.alive || !gameRunning) return;
  if (_frenzyUsed) return;
  if (player.frenCd > 0) return;
  player.frenzyActive = true;
  player.frenzyTimer = CFG.FREN_DUR;
  player.frenCd = CFG.FREN_CD;
  _frenzyUsed = true;
  playFrenzy();
  haptic([40, 20, 40, 20, 60]);
  disableAbility('btnTrail', 'R');
  const btn = $('btnTrail');
  if (btn) { btn.classList.add('af'); setTimeout(() => btn.classList.remove('af'), 300); }
  showToast('💫 FRENZY mode! One use spent');
}

export function pauseForQuit() {
  if (!gameRunning) return;
  gameRunning = false;
  const qd = $('quitDialog');
  if (qd) qd.classList.add('show');
}

export function resumeGame() {
  const qd = $('quitDialog');
  if (qd) qd.classList.remove('show');
  gameRunning = true;
}

export function confirmQuit() {
  const qd = $('quitDialog');
  if (qd) qd.classList.remove('show');
  goMenu();
}

// ══════════════════════════════════════════════════════════
// INTERNAL — Everything below is the original game logic
// ══════════════════════════════════════════════════════════

function hideAll() {
  ['scStart', 'scShop', 'scDeath', 'scEnd'].forEach(id => {
    const el = $(id);
    if (el) el.style.display = 'none';
  });
  const hud = $('hud');
  if (hud) hud.style.display = 'none';
}

function makeRadialTexture(stops) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(256, 256, 20, 256, 256, 256);
  stops.forEach(([p, col]) => g.addColorStop(p, col));
  c.fillStyle = g;
  c.fillRect(0, 0, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv);
  tex.needsUpdate = true;
  return tex;
}

function makeGroundTexture(base, flecks) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const c = cv.getContext('2d');
  c.fillStyle = base;
  c.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * cv.width;
    const y = Math.random() * cv.height;
    const s = 1 + Math.random() * 3;
    c.fillStyle = flecks[Math.floor(Math.random() * flecks.length)];
    c.fillRect(x, y, s, s);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 12);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function buildAtmosphere() {
  const skyGeo = new THREE.SphereGeometry(420, IS_MOBILE ? 20 : 32, IS_MOBILE ? 14 : 24);
  const skyTex = makeRadialTexture([
    [0, 'rgba(255,255,255,0.98)'],
    [0.18, 'rgba(255,220,170,0.92)'],
    [0.45, 'rgba(132,198,255,0.78)'],
    [1, 'rgba(44,92,154,0.98)'],
  ]);
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false, color: 0xffffff });
  _skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(_skyDome);

  const glowMat = new THREE.MeshBasicMaterial({
    map: makeRadialTexture([
      [0, 'rgba(255,250,220,0.95)'],
      [0.28, 'rgba(255,207,122,0.55)'],
      [0.55, 'rgba(255,140,84,0.14)'],
      [1, 'rgba(255,140,84,0)'],
    ]),
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  _skyGlow = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), glowMat);
  _skyGlow.position.set(-120, 90, -210);
  scene.add(_skyGlow);

  const sunMat = new THREE.MeshBasicMaterial({
    map: makeRadialTexture([
      [0, 'rgba(255,255,245,1)'],
      [0.32, 'rgba(255,232,170,0.95)'],
      [0.7, 'rgba(255,200,120,0.35)'],
      [1, 'rgba(255,200,120,0)'],
    ]),
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  _sunSprite = new THREE.Mesh(new THREE.PlaneGeometry(48, 48), sunMat);
  _sunSprite.position.set(-118, 92, -208);
  scene.add(_sunSprite);

  const cloudTex = makeRadialTexture([
    [0, 'rgba(255,255,255,0.85)'],
    [0.45, 'rgba(255,255,255,0.55)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  const cloudCount = IS_MOBILE ? 8 : 16;
  for (let i = 0; i < cloudCount; i++) {
    const cloud = new THREE.Mesh(
      new THREE.PlaneGeometry(22 + Math.random() * 34, 10 + Math.random() * 16),
      new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, opacity: 0.18 + Math.random() * 0.16, depthWrite: false, fog: false })
    );
    cloud.position.set((Math.random() - 0.5) * 300, 55 + Math.random() * 55, -140 - Math.random() * 120);
    cloud.rotation.z = (Math.random() - 0.5) * 0.35;
    cloud.userData = { drift: 0.015 + Math.random() * 0.035, bob: Math.random() * Math.PI * 2 };
    _clouds.push(cloud);
    scene.add(cloud);
  }
}

// ── Ground ───────────────────────────────────────────────
function buildGround() {
  const W = WORLD_SIZE;
  const grassTex = makeGroundTexture('#4f9636', ['rgba(38,90,24,0.28)', 'rgba(145,196,108,0.18)', 'rgba(255,255,255,0.05)']);
  const roadTex = makeGroundTexture('#36373d', ['rgba(255,255,255,0.025)', 'rgba(0,0,0,0.08)', 'rgba(90,100,116,0.08)']);
  mk(G.box(W * 2 + 100, 0.16, W * 2 + 100), sm(0x4a9030, { map: grassTex, roughness: 1, metalness: 0 }), city, 0, -0.22, 0);
  mk(G.box(W * 2 + 30, 0.28, W * 2 + 30), sm(0x3a3a3a, { map: roadTex, roughness: 0.92, metalness: 0.04 }), city, 0, -0.14, 0);
  mk(G.box(W * 2 + 8, 0.05, W * 2 + 8), bm(0x8fd4ff, { transparent: true, opacity: 0.05, depthWrite: false }), city, 0, -0.01, 0, 0, 0, 0, false);

  BLOCK_ORIGINS.forEach(({ ox, oz }) => {
    mk(G.box(BLOCK_WIDTH, 0.22, BLOCK_DEPTH), sm(0xc8bfaa, { roughness: 0.95, metalness: 0.02 }), city, ox + BLOCK_WIDTH / 2, 0.11, oz + BLOCK_DEPTH / 2);
    mk(G.box(1.1, 0.30, BLOCK_DEPTH + 2.2), lm(0x8a8070), city, ox - 0.55, 0.15, oz + BLOCK_DEPTH / 2);
    mk(G.box(1.1, 0.30, BLOCK_DEPTH + 2.2), lm(0x8a8070), city, ox + BLOCK_WIDTH + 0.55, 0.15, oz + BLOCK_DEPTH / 2);
    mk(G.box(BLOCK_WIDTH + 2.2, 0.30, 1.1), lm(0x8a8070), city, ox + BLOCK_WIDTH / 2, 0.15, oz - 0.55);
    mk(G.box(BLOCK_WIDTH + 2.2, 0.30, 1.1), lm(0x8a8070), city, ox + BLOCK_WIDTH / 2, 0.15, oz + BLOCK_DEPTH + 0.55);
  });
}

// ── Road Markings ────────────────────────────────────────
function buildRoadMarkings() {
  const Y = -0.12;
  function decal(cvs, x, z, w, h) {
    const tex = new THREE.CanvasTexture(cvs);
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, Y, z); city.add(mesh);
  }
  function mkCv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  const edgeAlpha = 0.30;
  function solidLine(x, z, w, h) {
    const cv = mkCv(4, 4); const c = cv.getContext('2d');
    c.fillStyle = `rgba(255,255,255,${edgeAlpha})`; c.fillRect(0, 0, 4, 4); decal(cv, x, z, w, h);
  }
  ROAD_CX.forEach(rx => { solidLine(rx - ROAD_WIDTH * 0.42, 0, 0.18, CITY_H); solidLine(rx + ROAD_WIDTH * 0.42, 0, 0.18, CITY_H); });
  ROAD_CZ.forEach(rz => { solidLine(0, rz - ROAD_WIDTH * 0.42, CITY_W, 0.18); solidLine(0, rz + ROAD_WIDTH * 0.42, CITY_W, 0.18); });
  const dashLen = 3.2, dashGap = 4.8, dashAlpha = 0.42;
  function yellowDash() { const cv = mkCv(8, 64); const c = cv.getContext('2d'); c.fillStyle = `rgba(240,200,40,${dashAlpha})`; c.fillRect(1, 2, 6, 60); return cv; }
  function yellowDashH() { const cv = mkCv(64, 8); const c = cv.getContext('2d'); c.fillStyle = `rgba(240,200,40,${dashAlpha})`; c.fillRect(2, 1, 60, 6); return cv; }
  ROAD_CX.forEach(rx => { let z = -CITY_H / 2; while (z < CITY_H / 2) { decal(yellowDash(), rx, z + dashLen / 2, dashLen * 0.068, dashLen); z += dashLen + dashGap; } });
  ROAD_CZ.forEach(rz => { let x = -CITY_W / 2; while (x < CITY_W / 2) { decal(yellowDashH(), x + dashLen / 2, rz, dashLen, dashLen * 0.068); x += dashLen + dashGap; } });
  function mkArrow(angleDeg) {
    const cv = mkCv(64, 128); const c = cv.getContext('2d');
    c.save(); c.translate(32, 64); c.rotate(angleDeg * Math.PI / 180); c.translate(-32, -64);
    c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(32, 96); c.lineTo(32, 44); c.stroke();
    c.beginPath(); c.moveTo(16, 58); c.lineTo(32, 36); c.lineTo(48, 58); c.stroke();
    c.restore(); return cv;
  }
  const aW = 1.8, aH = 2.8;
  ROAD_CX.forEach(rx => { for (let ri = 0; ri < ROAD_CZ.length - 1; ri++) { const midZ = (ROAD_CZ[ri] + ROAD_CZ[ri + 1]) / 2; decal(mkArrow(0), rx - ROAD_WIDTH * 0.21, midZ, aW, aH); decal(mkArrow(180), rx + ROAD_WIDTH * 0.21, midZ, aW, aH); } });
  ROAD_CZ.forEach(rz => { for (let ci = 0; ci < ROAD_CX.length - 1; ci++) { const midX = (ROAD_CX[ci] + ROAD_CX[ci + 1]) / 2; decal(mkArrow(90), midX, rz - ROAD_WIDTH * 0.21, aH, aW); decal(mkArrow(270), midX, rz + ROAD_WIDTH * 0.21, aH, aW); } });
  function stopLine() { const cv = mkCv(128, 6); const c = cv.getContext('2d'); c.fillStyle = 'rgba(255,255,255,0.38)'; c.fillRect(0, 0, 128, 6); return cv; }
  ROAD_CX.forEach(rx => { ROAD_CZ.forEach(rz => { const cv = stopLine(); decal(cv, rx - ROAD_WIDTH * 0.21, rz - ROAD_WIDTH * 0.48, ROAD_WIDTH * 0.4, 0.35); decal(cv, rx + ROAD_WIDTH * 0.21, rz + ROAD_WIDTH * 0.48, ROAD_WIDTH * 0.4, 0.35); const cv2 = mkCv(6, 128); const c2 = cv2.getContext('2d'); c2.fillStyle = 'rgba(255,255,255,0.38)'; c2.fillRect(0, 0, 6, 128); decal(cv2, rx - ROAD_WIDTH * 0.48, rz - ROAD_WIDTH * 0.21, 0.35, ROAD_WIDTH * 0.4); decal(cv2, rx + ROAD_WIDTH * 0.48, rz + ROAD_WIDTH * 0.21, 0.35, ROAD_WIDTH * 0.4); }); });
}

// ── Buildings ────────────────────────────────────────────
function ghostify(obj, on) {
  if (obj._ghost === on) return; obj._ghost = on;
  obj.mesh.traverse(ch => {
    if (!ch.isMesh) return;
    if (on) {
      if (!ch._oM) ch._oM = ch.material;
      if (!ch._gM) ch._gM = new THREE.MeshLambertMaterial({ color: ch._oM.color || 0xaaaaaa, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
      ch.material = ch._gM;
    } else { if (ch._oM) ch.material = ch._oM; }
  });
}

function makeBuilding(cx, cz, bw, bd, bh) {
  const ci = Math.floor(Math.random() * BUILDING_COLORS.length);
  const ri = Math.floor(Math.random() * ROOF_COLORS.length);
  const g = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: BUILDING_COLORS[ci], roughness: 0.82, metalness: 0.08 });
  const body = new THREE.Mesh(G.box(bw, bh, bd), wallMat);
  body.position.set(0, bh / 2, 0); body.castShadow = true; body.receiveShadow = true; g.add(body);
  if (bh > 12) { const sw = bw * 0.62, sd = bd * 0.62; const crownMat = new THREE.MeshStandardMaterial({ color: BUILDING_COLORS[(ci + 2) % BUILDING_COLORS.length], roughness: 0.72, metalness: 0.12 }); const crown = new THREE.Mesh(G.box(sw, bh * 0.26, sd), crownMat); crown.position.set(0, bh + bh * 0.13, 0); crown.castShadow = true; g.add(crown); }
  const roofMat = new THREE.MeshStandardMaterial({ color: ROOF_COLORS[ri], roughness: 0.58, metalness: 0.14 });
  const roof = new THREE.Mesh(G.box(bw + 0.3, 0.5, bd + 0.3), roofMat); roof.position.set(0, bh + 0.25, 0); roof.castShadow = true; g.add(roof);
  if (Math.random() > 0.45) { const hm = new THREE.MeshLambertMaterial({ color: 0x888888 }); const hv = new THREE.Mesh(G.box(1.4, 0.8, 1.4), hm); hv.position.set((Math.random() - 0.5) * bw * 0.4, bh + 0.75, (Math.random() - 0.5) * bd * 0.4); hv.castShadow = true; g.add(hv); }
  if (Math.random() > 0.58) { const am = new THREE.MeshLambertMaterial({ color: 0x909090 }); const ant = new THREE.Mesh(G.cyl(0.06, 0.06, 2.8, 6), am); ant.position.set((Math.random() - 0.5) * bw * 0.3, bh + 1.6, (Math.random() - 0.5) * bd * 0.3); ant.castShadow = true; g.add(ant); }
  if (Math.random() > 0.55) { const ac = ACCENT_COLORS[Math.floor(Math.random() * ACCENT_COLORS.length)]; const nm = new THREE.MeshLambertMaterial({ color: ac, emissive: new THREE.Color(ac), emissiveIntensity: 1.2 }); const ns = new THREE.Mesh(G.box(bw + 0.08, 0.28, bd + 0.08), nm); ns.position.set(0, bh * (0.4 + Math.random() * 0.3), 0); g.add(ns); }
  const wLit = new THREE.MeshBasicMaterial({ color: Math.random() > 0.5 ? 0xfffacc : 0xcceeff });
  const wDim = new THREE.MeshLambertMaterial({ color: 0x1a2530 });
  const wR = Math.floor(bh / 3.4), wC = Math.floor(bw / 2.6);
  for (let r = 0; r < wR; r++) for (let c = 0; c < wC; c++) { const lit = Math.random() > 0.32; const wx = -bw / 2 + 1.3 + c * 2.6, wy = 2.2 + r * 3.4; const wm = new THREE.Mesh(G.box(0.85, 1.05, 0.06), lit ? wLit : wDim); wm.position.set(wx, wy, bd / 2 + 0.03); g.add(wm); const wm2 = new THREE.Mesh(G.box(0.85, 1.05, 0.06), lit ? wLit : wDim); wm2.position.set(wx, wy, -bd / 2 - 0.03); g.add(wm2); }
  const sR = Math.floor(bh / 3.4), sC = Math.floor(bd / 2.6);
  for (let r = 0; r < sR; r++) for (let c = 0; c < sC; c++) { const lit = Math.random() > 0.32; const wz = -bd / 2 + 1.3 + c * 2.6, wy = 2.2 + r * 3.4; const wm = new THREE.Mesh(G.box(0.06, 1.05, 0.85), lit ? wLit : wDim); wm.position.set(bw / 2 + 0.03, wy, wz); g.add(wm); const wm2 = new THREE.Mesh(G.box(0.06, 1.05, 0.85), lit ? wLit : wDim); wm2.position.set(-bw / 2 - 0.03, wy, wz); g.add(wm2); }
  g.position.set(cx, 0, cz); city.add(g);
  const sz = Math.max(bw, bd) / 2 + bh / 10;
  const pts = Math.floor(bh * 4 + bw * bd * 0.5);
  const sw = { mesh: g, x: cx, z: cz, size: sz, pts, type: 'building', alive: true, _ghost: false, velX: 0, velZ: 0, _bh: bh };
  bldgSW.push(sw); return sw;
}

const MG = 1.9, GAP = 1.5;
function placeBuildingsInBlock(ox, oz) {
  const iw = BLOCK_WIDTH - MG * 2, id = BLOCK_DEPTH - MG * 2, ix = ox + MG, iz = oz + MG;
  const layout = Math.random();
  if (layout < 0.28) { makeBuilding(ix + iw / 2, iz + id / 2, iw * (0.62 + Math.random() * 0.28), id * (0.62 + Math.random() * 0.28), 6 + Math.random() * 26); }
  else if (layout < 0.64) { const ratio = 0.38 + Math.random() * 0.24; const w1 = (iw - GAP) * ratio, w2 = (iw - GAP) * (1 - ratio); if (w1 > 4.5 && w2 > 4.5) { makeBuilding(ix + w1 / 2, iz + id / 2, w1, id * (0.55 + Math.random() * 0.35), 5 + Math.random() * 28); makeBuilding(ix + w1 + GAP + w2 / 2, iz + id / 2, w2, id * (0.55 + Math.random() * 0.35), 5 + Math.random() * 24); } else makeBuilding(ix + iw / 2, iz + id / 2, iw * 0.7, id * 0.7, 6 + Math.random() * 22); }
  else { const ratio = 0.42 + Math.random() * 0.16; const d1 = (id - GAP) * ratio, d2 = (id - GAP) * (1 - ratio); if (d1 > 4 && d2 > 4) { makeBuilding(ix + iw / 2, iz + d1 / 2, iw * (0.55 + Math.random() * 0.35), d1, 5 + Math.random() * 24); makeBuilding(ix + iw / 2, iz + d1 + GAP + d2 / 2, iw * (0.50 + Math.random() * 0.35), d2, 4 + Math.random() * 18); } else makeBuilding(ix + iw / 2, iz + id / 2, iw * 0.7, id * 0.7, 5 + Math.random() * 22); }
}

// ── Park Objects ─────────────────────────────────────────
function mkParkLamp(x, z) { const g = new THREE.Group(); mk(G.cyl(0.055, 0.075, 3.0, 8), lm(0x446644), g, 0, 1.5, 0); mk(G.sph(0.32, 8, 7), lm(0x335533), g, 0, 3.12, 0); mk(G.sph(0.18, 6, 5), lm(0xffffcc, { emissive: 0x996620, emissiveIntensity: 1.4 }), g, 0, 3.12, 0); return mkSW(g, x, z, 0.44, 3, 'parklamp'); }
function mkShrub(x, z) { const g = new THREE.Group(); const cr = 0.5 + Math.random() * 0.3; mk(G.cyl(0.07, 0.1, 0.36, 7), lm(0x5a3a1a), g, 0, 0.18, 0); mk(G.sph(cr, 9, 7), lm(0x1a7a22 + (Math.floor(Math.random() * 5) * 0x040800)), g, 0, cr + 0.26, 0); if (Math.random() > 0.48) mk(G.sph(cr * 0.62, 7, 6), lm(0x2a8a28), g, (Math.random() - 0.5) * 0.38, cr + 0.48, 0.14); return mkSW(g, x, z, 0.8, 4, 'shrub'); }
function mkFlowerBed(x, z) { const FCOLS = [0xff4488, 0xffdd22, 0xff6622, 0xee44bb, 0xffffff, 0xff2255, 0xaa88ff]; const g = new THREE.Group(); mk(G.cyl(0.54, 0.62, 0.14, 10), lm(0x5a3a1a), g, 0, 0.07, 0); for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2, r = 0.24 + Math.random() * 0.18; const fc = FCOLS[i % FCOLS.length]; mk(G.cyl(0.022, 0.028, 0.36, 5), lm(0x228822), g, Math.cos(a) * r, 0.18, Math.sin(a) * r); mk(G.sph(0.08 + Math.random() * 0.036, 6, 5), lm(fc, { emissive: fc, emissiveIntensity: 0.38 }), g, Math.cos(a) * r, 0.42 + Math.random() * 0.07, Math.sin(a) * r); } return mkSW(g, x, z, 0.74, 4, 'flower'); }
function mkBalloon(x, z) { const BCOLS2 = [0xff2244, 0xffdd00, 0x22aaff, 0xff6600, 0xaa44ff, 0x00cc66, 0xff88cc]; const col = BCOLS2[Math.floor(Math.random() * BCOLS2.length)]; const g = new THREE.Group(); mk(G.cyl(0.018, 0.018, 1.48, 5), lm(0x888888), g, 0, 0.74, 0); mk(G.sph(0.29, 9, 7), lm(col, { emissive: col, emissiveIntensity: 0.22 }), g, 0, 1.8, 0); mk(G.sph(0.09, 6, 5), lm(0xffffff, { transparent: true, opacity: 0.55 }), g, 0.09, 1.9, 0.09); return mkSW(g, x, z, 0.48, 3, 'balloon'); }
function mkPicnicTable(x, z, ry = 0) { const g = new THREE.Group(); mk(G.box(2.5, 0.15, 1.1), lm(0x9c7040), g, 0, 0.74, 0); [-.72, .72].forEach(bz => mk(G.box(2.3, 0.1, 0.38), lm(0x7a5820), g, 0, 0.42, bz)); [[-1, -.42], [-1, .42], [1, -.42], [1, .42]].forEach(([lx, lz]) => mk(G.box(0.1, 0.72, 0.1), lm(0x555555), g, lx, 0.36, lz)); mk(G.cyl(0.04, 0.04, 1.6, 6), lm(0xcccccc), g, 0, 1.54, 0); mk(G.cone(1.05, 0.3, 10), lm(0xff4422, { transparent: true, opacity: 0.9 }), g, 0, 2.52, 0); g.rotation.y = ry; return mkSW(g, x, z, 1.32, 8, 'picnic'); }

const HUT_WCOLS = [0xd4a06a, 0xe8c890, 0xc09560, 0xb87c5a, 0xe0b880, 0xcc9966];
const HUT_RCOLS = [0xa03520, 0x7a2818, 0x8b4513, 0x903018, 0xcc4422, 0x882200];
function mkHut(x, z, ry = 0) { const g = new THREE.Group(); const wc = HUT_WCOLS[Math.floor(Math.random() * HUT_WCOLS.length)]; const rc = HUT_RCOLS[Math.floor(Math.random() * HUT_RCOLS.length)]; mk(G.box(2.3, 2.3, 2.3), lm(wc), g, 0, 1.15, 0); mk(G.cone(2.0, 1.6, 4), lm(rc), g, 0, 3.1, 0); mk(G.box(0.7, 1.2, 0.12), lm(0x5a3a1a), g, 0, 0.6, 1.16); mk(G.sph(0.07, 6, 5), lm(0xccaa00), g, 0.22, 0.65, 1.19); g.rotation.y = ry; return mkSW(g, x, z, 1.6, 10, 'hut'); }
function mkFoodStall(x, z, ry = 0) { const g = new THREE.Group(); mk(G.box(2.6, 1.6, 1.5), lm(0xc09040), g, 0, 0.8, 0); mk(G.box(2.8, 0.12, 1.7), lm(0xdd4422), g, 0, 1.62, 0); mk(G.cyl(0.06, 0.06, 2.6, 6), lm(0x888888), g, -1.2, 1.3, -0.65); mk(G.cyl(0.06, 0.06, 2.6, 6), lm(0x888888), g, 1.2, 1.3, -0.65); mk(G.box(2.6, 0.08, 1.7), lm(0xff6633, { transparent: true, opacity: 0.8 }), g, 0, 2.65, 0); g.rotation.y = ry; return mkSW(g, x, z, 1.6, 9, 'stall'); }
function mkStatue(x, z, ry = 0) { const g = new THREE.Group(); mk(G.box(1.2, 0.5, 1.2), lm(0x888888), g, 0, 0.25, 0); mk(G.cyl(0.2, 0.24, 2.0, 8), lm(0xaaaaaa), g, 0, 1.5, 0); mk(G.sph(0.28, 8, 7), lm(0xaaaaaa), g, 0, 2.7, 0); mk(G.cyl(0.07, 0.09, 0.7, 6), lm(0xaaaaaa), g, -0.35, 2.1, 0, 0, 0, 0.6); mk(G.cyl(0.07, 0.09, 0.7, 6), lm(0xaaaaaa), g, 0.35, 2.1, 0, 0, 0, -0.6); g.rotation.y = ry; return mkSW(g, x, z, 1.0, 7, 'statue'); }
function mkIceCreamCart(x, z, ry = 0) { const g = new THREE.Group(); mk(G.box(1.8, 1.2, 1.0), lm(0xffffff), g, 0, 0.6, 0); mk(G.box(1.8, 0.08, 1.0), lm(0xff88aa), g, 0, 1.22, 0); [[-0.7, -0.5], [0.7, -0.5]].forEach(([wx, wz]) => { mk(G.cyl(0.22, 0.22, 0.12, 12), lm(0x1a1a1a), g, wx, 0.12, wz, 0, 0, Math.PI / 2); }); mk(G.cyl(0.04, 0.04, 1.4, 6), lm(0x888888), g, 0.9, 1.9, 0); mk(G.box(1.4, 0.06, 1.0), lm(0xff4488, { transparent: true, opacity: 0.85 }), g, 0.2, 2.6, 0); [[-0.4, 0xffdd44], [0, 0xff8866], [0.4, 0xaaddff]].forEach(([sx, sc]) => mk(G.cone(0.12, 0.38, 6), lm(sc), g, sx, 1.44, 0)); g.rotation.y = ry; return mkSW(g, x, z, 1.2, 7, 'icecream'); }
function mkFountain(cx, cz) { const g = new THREE.Group(); mk(G.cyl(1.9, 2.1, 0.55, 18), lm(0x8a8a8a), g, 0, 0.27, 0); mk(G.cyl(1.6, 1.8, 0.15, 18), lm(0x5599cc, { transparent: true, opacity: 0.6 }), g, 0, 0.56, 0); mk(G.cyl(0.18, 0.22, 1.4, 10), lm(0x999999), g, 0, 1.24, 0); mk(G.cyl(0.7, 0.8, 0.2, 14), lm(0x8a8a8a), g, 0, 1.96, 0); mk(G.cyl(0.5, 0.6, 0.08, 12), lm(0x66aadd, { transparent: true, opacity: 0.5 }), g, 0, 2.08, 0); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; mk(G.sph(0.08 + Math.random() * 0.06, 6, 5), lm(0xaaddff, { transparent: true, opacity: 0.5 + Math.random() * 0.3 }), g, Math.cos(a) * 0.38, 2.2 + Math.random() * 0.5, Math.sin(a) * 0.38); } return mkSW(g, cx, cz, 2.2, 18, 'fountain'); }

function makePark(ox, oz) {
  const BW = BLOCK_WIDTH, BD = BLOCK_DEPTH;
  const cx = ox + BW / 2, cz = oz + BD / 2;
  // Park ground raised well above road surface to prevent z-fighting
  const parkGround = mk(G.box(BW, 0.30, BD), lm(0x3d9128), city, cx, 0.16, cz);
  parkGround.renderOrder = 2; parkGround.receiveShadow = true;
  // Paths
  const path1 = mk(G.box(BW * 0.54, 0.14, 2.1), lm(0xc8b888), city, cx, 0.33, cz);
  path1.renderOrder = 3;
  const path2 = mk(G.box(2.1, 0.14, BD * 0.54), lm(0xc8b888), city, cx, 0.33, cz);
  path2.renderOrder = 3;
  // Grass patches
  [[-.36, -.36], [.36, -.36], [-.36, .36], [.36, .36]].forEach(([fx, fz]) => {
    const patch = mk(G.box(BW * 0.42, 0.14, BD * 0.42), lm(0x2e8018), city, cx + fx * BW * 0.36, 0.32, cz + fz * BD * 0.36);
    patch.renderOrder = 3;
  });
  // Hedges
  [[-BW * 0.46, 0, 'h'], [BW * 0.46, 0, 'h'], [0, -BD * 0.46, 'v'], [0, BD * 0.46, 'v']].forEach(([fx, fz, axis]) => {
    const hedge = mk(axis === 'h' ? G.box(0.72, 0.42, BD * 0.52) : G.box(BW * 0.52, 0.42, 0.72), lm(0x1e6614), city, cx + fx, 0.42, cz + fz);
    hedge.renderOrder = 3;
  });
  [[BW * 0.39, BD * 0.39], [-(BW * 0.39), BD * 0.39], [BW * 0.39, -(BD * 0.39)], [-(BW * 0.39), -(BD * 0.39)]].forEach(([fx, fz]) => parkSW.push(mkParkLamp(cx + fx, cz + fz)));
  parkSW.push(mkFountain(cx, cz));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.22, r = 3.4 + Math.random() * 0.7; const px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r; const roll = Math.random(); if (roll > 0.55) parkSW.push(mkFlowerBed(px, pz)); else if (roll > 0.25) parkSW.push(mkBalloon(px, pz)); else parkSW.push(mkShrub(px, pz)); }
  const variant = Math.floor(Math.random() * 4);
  const ax = cx - BW * 0.27, az = cz - BD * 0.29;
  switch (variant) { case 0: parkSW.push(mkHut(ax, az, Math.random() * Math.PI)); break; case 1: parkSW.push(mkFoodStall(ax, az, Math.random() * Math.PI)); break; case 2: parkSW.push(mkStatue(ax, az, Math.random() * Math.PI)); break; default: parkSW.push(mkPicnicTable(ax, az, Math.random() * Math.PI * 0.5)); }
  parkSW.push(mkShrub(ax - 2.3, az - 0.7));
  if (Math.random() > 0.4) parkSW.push(mkBin(ax + 2.1, az + 0.5));
  if (Math.random() > 0.5) parkSW.push(mkFlowerBed(ax - 0.6, az + 1.6));
  const bx = cx + BW * 0.27, bz = cz - BD * 0.29;
  switch ((variant + 1) % 4) { case 0: parkSW.push(mkHut(bx, bz, Math.random() * Math.PI)); break; case 1: parkSW.push(mkIceCreamCart(bx, bz, Math.random() * Math.PI * 0.5)); break; case 2: parkSW.push(mkFoodStall(bx, bz, Math.random() * Math.PI)); break; default: parkSW.push(mkStatue(bx, bz, Math.random() * Math.PI)); }
  parkSW.push(mkShrub(bx + 2.1, bz - 0.6));
  if (Math.random() > 0.5) parkSW.push(mkBalloon(bx - 0.9, bz + 1.3));
  if (Math.random() > 0.4) parkSW.push(mkPicnicTable(bx + 0.4, bz + 2.2, Math.random() * Math.PI * 0.5));
  const ccx = cx - BW * 0.27, ccz = cz + BD * 0.29;
  switch ((variant + 2) % 4) { case 0: parkSW.push(mkPicnicTable(ccx, ccz, Math.random() * Math.PI * 0.5)); break; case 1: parkSW.push(mkHut(ccx, ccz, Math.random() * Math.PI)); break; case 2: parkSW.push(mkIceCreamCart(ccx, ccz, Math.random() * Math.PI * 0.5)); break; default: parkSW.push(mkFoodStall(ccx, ccz, Math.random() * Math.PI)); }
  parkSW.push(mkShrub(ccx - 1.9, ccz + 0.6));
  parkSW.push(mkFlowerBed(ccx + 1.4, ccz + 1.4));
  if (Math.random() > 0.45) parkSW.push(mkBench(ccx + 0.9, ccz - 1.7, Math.random() * Math.PI * 0.5));
  if (Math.random() > 0.5) parkSW.push(mkBalloon(ccx - 1.2, ccz + 0.8));
  const dx = cx + BW * 0.27, dz = cz + BD * 0.29;
  switch ((variant + 3) % 4) { case 0: parkSW.push(mkIceCreamCart(dx, dz, Math.random() * Math.PI * 0.5)); break; case 1: parkSW.push(mkPicnicTable(dx, dz, Math.random() * Math.PI * 0.5)); break; case 2: parkSW.push(mkHut(dx, dz, Math.random() * Math.PI)); break; default: parkSW.push(mkStatue(dx, dz, Math.random() * Math.PI)); }
  parkSW.push(mkFlowerBed(dx - 1.5, dz + 0.7));
  if (Math.random() > 0.4) parkSW.push(mkShrub(dx + 2.0, dz + 0.4));
  if (Math.random() > 0.5) parkSW.push(mkBin(dx - 0.6, dz - 1.8));
  if (Math.random() > 0.6) parkSW.push(mkBalloon(dx + 1.4, dz - 0.5));
  for (let i = 0; i < 3; i++) { const side = i % 2 === 0 ? 1 : -1; const pr = Math.random(); const ppx = cx + side * (BW * 0.38 + Math.random() * 0.9), ppz = cz + (Math.random() - 0.5) * BD * 0.38; if (pr > 0.55) parkSW.push(mkShrub(ppx, ppz)); else parkSW.push(mkFlowerBed(ppx, ppz)); }
}

// ── Street Objects ───────────────────────────────────────
function mkLamp(x, z) { const g = new THREE.Group(); mk(G.cyl(0.07, 0.09, 4.2, 7), lm(0x777777), g, 0, 2.1, 0); mk(G.box(0.8, 0.14, 0.14), lm(0x777777), g, 0.4, 4.35, 0); mk(G.box(0.35, 0.26, 0.26), lm(0xfffde7, { emissive: 0x997720, emissiveIntensity: 1.2 }), g, 0.8, 4.18, 0); const halo = new THREE.Mesh(G.sph(0.18, 6, 5), bm(0xffee88, { transparent: true, opacity: 0.55, depthWrite: false })); halo.position.set(0.8, 4.18, 0); g.add(halo); return mkSW(g, x, z, 0.45, 4, 'lamp'); }
function mkHydrant(x, z) { const g = new THREE.Group(); mk(G.cyl(0.23, 0.29, 0.64, 10), lm(0xdd2222), g, 0, 0.32, 0); mk(G.cyl(0.17, 0.21, 0.27, 10), lm(0xdd2222), g, 0, 0.76, 0); mk(G.sph(0.13, 8, 6), lm(0xffcc00), g, 0, 0.94, 0); mk(G.cyl(0.07, 0.07, 0.24, 6), lm(0xdd2222), g, 0.3, 0.46, 0, 0, 0, Math.PI / 2); return mkSW(g, x, z, 0.7, 5, 'hydrant'); }
function mkBench(x, z, ry = 0) { const g = new THREE.Group(); mk(G.box(1.9, 0.13, 0.66), lm(0x9c6c3c), g, 0, 0.5, 0); mk(G.box(1.9, 0.56, 0.1), lm(0x9c6c3c), g, 0, 0.85, -0.26); [-0.75, 0.75].forEach(lx => { mk(G.box(0.1, 0.52, 0.62), lm(0x7a5020), g, lx, 0.26, 0); }); g.rotation.y = ry; return mkSW(g, x, z, 0.92, 4, 'bench'); }
function mkBin(x, z) { const g = new THREE.Group(); mk(G.cyl(0.21, 0.25, 0.65, 8), lm(0x444444), g, 0, 0.32, 0); mk(G.cyl(0.23, 0.21, 0.07, 8), lm(0x222222), g, 0, 0.69, 0); return mkSW(g, x, z, 0.62, 3, 'bin'); }
function mkMailbox(x, z, ry = 0) { const g = new THREE.Group(); mk(G.cyl(0.07, 0.09, 1.15, 7), lm(0x888888), g, 0, 0.58, 0); mk(G.box(0.54, 0.44, 0.4), lm(0x1050c0), g, 0, 1.22, 0); mk(G.box(0.54, 0.07, 0.4), lm(0x0a3a90), g, 0, 1.46, 0); g.rotation.y = ry; return mkSW(g, x, z, 0.64, 3, 'mailbox'); }
function mkDumpster(x, z, ry = 0) { const g = new THREE.Group(); mk(G.box(2.4, 1.3, 1.2), lm(0x276622), g, 0, 0.65, 0); mk(G.box(2.4, 0.11, 1.2), lm(0x1a4d14), g, 0, 1.32, 0); [-0.85, 0.85].forEach(lx => mk(G.box(0.44, 0.14, 1.0), lm(0x1a4d14), g, lx, 1.39, 0)); g.rotation.y = ry; return mkSW(g, x, z, 1.42, 7, 'dumpster'); }
function mkCone(x, z) { const g = new THREE.Group(); mk(G.cone(0.28, 1.1, 8), lm(0xff5500), g, 0, 0.55, 0); mk(G.cyl(0.02, 0.27, 0.15, 8), lm(0xffffff), g, 0, 0.65, 0); mk(G.cyl(0.3, 0.31, 0.09, 8), lm(0xffffff), g, 0, 0.32, 0); return mkSW(g, x, z, 0.64, 2, 'cone'); }
function mkTree(x, z, big = false) { const g = new THREE.Group(); const th = big ? 2.5 : 1.3; const tr = big ? 0.22 : 0.13; const cr = big ? 1.55 : 0.9; mk(G.cyl(tr * 0.6, tr, th, 7), lm(0x8b5e3c), g, 0, th / 2, 0); mk(G.sph(cr + Math.random() * 0.3, big ? 10 : 8, 7), lm(0x228830 + (Math.floor(Math.random() * 4) * 0x081000)), g, 0, th + cr * 0.7, 0); if (big) mk(G.sph(cr * 0.65, 8, 6), lm(0x3aaa30), g, -0.3, th + cr * 0.5, 0.2); return mkSW(g, x, z, big ? 1.6 : 0.85, big ? 12 : 5, big ? 'bigtree' : 'tree'); }
function mkPerson(x, z) { const g = new THREE.Group(); const sk = lm(SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)]); mk(G.cyl(0.2, 0.24, 1.12, 8), sk, g, 0, 0.56, 0); mk(G.cyl(0.19, 0.21, 0.54, 8), lm(Math.random() * 0xffffff | 0), g, 0, 0.8, 0); mk(G.sph(0.23, 8, 7), sk, g, 0, 1.38, 0); mk(G.cyl(0.06, 0.08, 0.56, 6), sk, g, -0.3, 0.86, 0, 0, 0, 0.5); mk(G.cyl(0.06, 0.08, 0.56, 6), sk, g, 0.3, 0.86, 0, 0, 0, -0.5); return mkSW(g, x, z, 0.66, 2, 'person'); }

function buildCarMesh(ci) { const g = new THREE.Group(); const cm = lm(CAR_COLORS[ci % CAR_COLORS.length]); mk(G.box(3.4, 0.88, 1.72), cm, g, 0, 0.52, 0); mk(G.box(2.0, 0.82, 1.6), cm, g, -0.22, 1.32, 0); mk(G.box(0.11, 0.64, 1.42), lm(0xaaddff, { transparent: true, opacity: 0.45 }), g, 0.76, 1.3, 0); [[-1.12, 0.4, -0.86], [-1.12, 0.4, 0.86], [1.12, 0.4, -0.86], [1.12, 0.4, 0.86]].forEach(([wx, wy, wz]) => { const wg = new THREE.Group(); mk(G.cyl(0.37, 0.37, 0.28, 12), lm(0x1a1a1a), wg, 0, 0, 0, 0, 0, Math.PI / 2); mk(G.cyl(0.2, 0.2, 0.29, 8), lm(0xbbbbbb), wg, 0, 0, 0, 0, 0, Math.PI / 2); wg.position.set(wx, wy, wz); g.add(wg); }); mk(G.box(0.3, 0.2, 0.09), lm(0xfffde7, { emissive: 0x887020, emissiveIntensity: 1 }), g, -1.6, 0.5, -0.55); mk(G.box(0.3, 0.2, 0.09), lm(0xfffde7, { emissive: 0x887020, emissiveIntensity: 1 }), g, -1.6, 0.5, 0.55); mk(G.box(0.28, 0.18, 0.09), lm(0xff0000, { emissive: 0x880000, emissiveIntensity: 0.8 }), g, 1.6, 0.5, -0.55); mk(G.box(0.28, 0.18, 0.09), lm(0xff0000, { emissive: 0x880000, emissiveIntensity: 0.8 }), g, 1.6, 0.5, 0.55); return g; }

function spawnMovingCars() { movingCars.forEach(c => { if (c.mesh) scene.remove(c.mesh); }); movingCars.length = 0; ROAD_CX.forEach((rx, ri) => { const n = 4 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) { const dir = i % 2 === 0 ? 1 : -1; const lx = rx + (dir > 0 ? -LANE : LANE); const startZ = -CITY_H / 2 + Math.random() * CITY_H; const ry = dir > 0 ? -Math.PI / 2 : Math.PI / 2; const g = buildCarMesh((ri * 7 + i) % CAR_COLORS.length); g.rotation.y = ry; const sw = mkSW(g, lx, startZ, 1.85, 12, 'movingcar'); sw._axis = 'z'; sw._dir = dir; sw._fixed = lx; sw._spd = 0.08 + Math.random() * 0.1; movingCars.push(sw); } }); ROAD_CZ.forEach((rz, ri) => { const n = 4 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) { const dir = i % 2 === 0 ? 1 : -1; const lz = rz + (dir > 0 ? LANE : -LANE); const startX = -CITY_W / 2 + Math.random() * CITY_W; const ry = dir > 0 ? 0 : Math.PI; const g = buildCarMesh((ri * 5 + i) % CAR_COLORS.length); g.rotation.y = ry; const sw = mkSW(g, startX, lz, 1.85, 12, 'movingcar'); sw._axis = 'x'; sw._dir = dir; sw._fixed = lz; sw._spd = 0.08 + Math.random() * 0.1; movingCars.push(sw); } }); }
function updateMovingCars() { movingCars.forEach(car => { if (!car.alive) return; if (car._axis === 'z') { car.z += car._dir * car._spd; car.mesh.position.z = car.z; car.mesh.position.x = car._fixed; if (car.z > CITY_H / 2 + 8) car.z = -CITY_H / 2 - 8; if (car.z < -CITY_H / 2 - 8) car.z = CITY_H / 2 + 8; } else { car.x += car._dir * car._spd; car.mesh.position.x = car.x; car.mesh.position.z = car._fixed; if (car.x > CITY_W / 2 + 8) car.x = -CITY_W / 2 - 8; if (car.x < -CITY_W / 2 - 8) car.x = CITY_W / 2 + 8; } }); }

function spawnNPCs() { npcs.length = 0; for (let i = 0; i < 24; i++) { const g = new THREE.Group(); const sk = lm(SKIN_TONES[i % SKIN_TONES.length]); mk(G.cyl(0.18, 0.2, 0.92, 8), sk, g, 0, 0.46, 0); mk(G.cyl(0.17, 0.19, 0.4, 8), lm(Math.random() * 0xffffff | 0), g, 0, 0.7, 0); mk(G.sph(0.21, 8, 7), sk, g, 0, 1.14, 0); const armL = mk(G.cyl(0.055, 0.07, 0.44, 6), sk, g, -0.25, 0.76, 0, 0, 0, 0.42); const armR = mk(G.cyl(0.055, 0.07, 0.44, 6), sk, g, 0.25, 0.76, 0, 0, 0, -0.42); const bo = BLOCK_ORIGINS[i % BLOCK_ORIGINS.length]; const x = bo.ox + 1.5 + Math.random() * (BLOCK_WIDTH - 3); const z = bo.oz + 1.5 + Math.random() * (BLOCK_DEPTH - 3); const sw = mkSW(g, x, z, 0.66, 3, 'npc'); sw._dir = Math.random() * Math.PI * 2; sw._spd = 0.022 + Math.random() * 0.022; sw._panicTimer = 0; sw._wanderTimer = Math.random() * 80 | 0; sw._homeX = x; sw._homeZ = z; sw._armL = armL; sw._armR = armR; npcs.push(sw); swallowables.push(sw); } }

function updateNPCs() { const t = Date.now() * 0.005; const allHoles = []; if (player && player.alive) allHoles.push(player); enemies.forEach(e => { if (e.alive) allHoles.push(e); }); npcs.forEach((n, i) => { if (!n.alive) return; let threat = null, threatDist = Infinity; for (const h of allHoles) { if (h.radius < n.size * 1.15) continue; const d = Math.hypot(n.x - h.x, n.z - h.z); const dangerR = h.radius * 7; if (d < dangerR && d < threatDist) { threatDist = d; threat = h; } } if (threat) { const fleeAngle = Math.atan2(n.z - threat.z, n.x - threat.x); n._dir = fleeAngle + Math.sin(t * 3 + i) * 0.28; const urgency = Math.max(0, 1 - threatDist / (threat.radius * 7)); n._spd = 0.045 + urgency * 0.11; n._panicTimer = 90; if (n._armL) { n._armL.rotation.x = Math.sin(t * 9 + i) * 0.7; n._armR.rotation.x = Math.cos(t * 9 + i) * 0.7; } } else { if (n._panicTimer > 0) n._panicTimer--; n._wanderTimer--; if (n._wanderTimer <= 0) { n._dir += (Math.random() - 0.5) * Math.PI * 0.65; n._wanderTimer = 55 + Math.random() * 110 | 0; n._spd = 0.018 + Math.random() * 0.022; } if (n._armL) { n._armL.rotation.x = Math.sin(t * 2.5 + i) * 0.18; n._armR.rotation.x = Math.cos(t * 2.5 + i) * 0.18; } } const nx = n.mesh.position.x + Math.cos(n._dir) * n._spd; const nz = n.mesh.position.z + Math.sin(n._dir) * n._spd; if (Math.abs(nx - n._homeX) > BLOCK_WIDTH * 0.45) n._dir = Math.PI - n._dir + (Math.random() - 0.5) * 0.5; else n.mesh.position.x = nx; if (Math.abs(nz - n._homeZ) > BLOCK_DEPTH * 0.45) n._dir = -n._dir + (Math.random() - 0.5) * 0.5; else n.mesh.position.z = nz; n.x = n.mesh.position.x; n.z = n.mesh.position.z; n.mesh.position.y = Math.abs(Math.sin(t + i)) * 0.07; n.mesh.rotation.y = -n._dir + Math.PI * 0.5; }); }

function spawnStreetObjects() {
  const BW = BLOCK_WIDTH, BD = BLOCK_DEPTH;
  BLOCK_ORIGINS.forEach(({ ox, oz }, bi) => {
    const isPark = PARK_BLOCK_IDX.has(bi);
    const cx = ox + BW / 2, cz = oz + BD / 2;
    if (!isPark) {
      const TSPZ = 5.2, TSPX = 5.4, TSTRIP = 0.95;
      for (let tz = oz + 2.4; tz < oz + BD - 2; tz += TSPZ + Math.random() * 1.2) if (Math.random() > 0.18) swallowables.push(mkTree(ox + TSTRIP, tz, false));
      for (let tz = oz + 2.4; tz < oz + BD - 2; tz += TSPZ + Math.random() * 1.2) if (Math.random() > 0.18) swallowables.push(mkTree(ox + BW - TSTRIP, tz, false));
      for (let tx = ox + 2.4; tx < ox + BW - 2; tx += TSPX + Math.random() * 1.2) if (Math.random() > 0.22) swallowables.push(mkTree(tx, oz + TSTRIP, false));
      for (let tx = ox + 2.4; tx < ox + BW - 2; tx += TSPX + Math.random() * 1.2) if (Math.random() > 0.22) swallowables.push(mkTree(tx, oz + BD - TSTRIP, false));
      if (Math.random() > 0.72) swallowables.push(mkTree(ox + TSTRIP + 0.4, oz + TSTRIP + 0.4, true));
      if (Math.random() > 0.78) swallowables.push(mkTree(ox + BW - TSTRIP - 0.4, oz + BD - TSTRIP - 0.4, true));
      const LO = 0.9;
      swallowables.push(mkLamp(ox - LO, oz - LO)); swallowables.push(mkLamp(ox + BW + LO, oz - LO));
      swallowables.push(mkLamp(ox - LO, oz + BD + LO)); swallowables.push(mkLamp(ox + BW + LO, oz + BD + LO));
      swallowables.push(mkLamp(ox - LO, oz + BD * 0.5)); swallowables.push(mkLamp(ox + BW + LO, oz + BD * 0.5));
      if (BW > 22) { swallowables.push(mkLamp(cx, oz - LO)); swallowables.push(mkLamp(cx, oz + BD + LO)); }
      if (Math.random() > 0.42) swallowables.push(mkHydrant(ox + 1.5, oz + BD * 0.44));
      if (Math.random() > 0.48) swallowables.push(mkHydrant(ox + BW - 1.5, oz + BD * 0.6));
      if (Math.random() > 0.48) swallowables.push(mkBench(cx, oz - 1.0, 0));
      if (Math.random() > 0.48) swallowables.push(mkBench(cx, oz + BD + 1.0, Math.PI));
      if (Math.random() > 0.5) swallowables.push(mkBench(ox - 1.1, cz, -Math.PI / 2));
      if (Math.random() > 0.52) swallowables.push(mkBin(ox + 2.2, oz + 1.5));
      if (Math.random() > 0.52) swallowables.push(mkBin(ox + BW - 2.2, oz + BD - 1.5));
      if (Math.random() > 0.58) swallowables.push(mkMailbox(ox + BW - 2.0, oz + 1.8, Math.random() * Math.PI));
      if (Math.random() > 0.5) swallowables.push(mkDumpster(ox + BW - 1.6, oz + BD - 1.6, Math.random() * Math.PI));
      if (Math.random() > 0.48) { const cm = buildCarMesh(Math.floor(Math.random() * CAR_COLORS.length)); cm.rotation.y = Math.random() > 0.5 ? 0 : Math.PI; swallowables.push(mkSW(cm, ox - 2.3, oz + BD * (0.12 + Math.random() * 0.3), 1.85, 10, 'car')); }
      if (Math.random() > 0.55) { const cm = buildCarMesh(Math.floor(Math.random() * CAR_COLORS.length)); cm.rotation.y = Math.random() > 0.5 ? 0 : Math.PI; swallowables.push(mkSW(cm, ox - 2.3, oz + BD * (0.52 + Math.random() * 0.3), 1.85, 10, 'car')); }
      if (Math.random() > 0.48) { const cm = buildCarMesh(Math.floor(Math.random() * CAR_COLORS.length)); cm.rotation.y = Math.random() > 0.5 ? 0 : Math.PI; swallowables.push(mkSW(cm, ox + BW + 2.3, oz + BD * (0.18 + Math.random() * 0.32), 1.85, 10, 'car')); }
      if (Math.random() > 0.52) { const cm = buildCarMesh(Math.floor(Math.random() * CAR_COLORS.length)); cm.rotation.y = Math.random() > 0.5 ? Math.PI / 2 : -Math.PI / 2; swallowables.push(mkSW(cm, ox + BW * (0.12 + Math.random() * 0.28), oz - 2.3, 1.85, 10, 'car')); }
      if (Math.random() > 0.58) { const cm = buildCarMesh(Math.floor(Math.random() * CAR_COLORS.length)); cm.rotation.y = Math.random() > 0.5 ? Math.PI / 2 : -Math.PI / 2; swallowables.push(mkSW(cm, ox + BW * (0.52 + Math.random() * 0.28), oz - 2.3, 1.85, 10, 'car')); }
      const np = 2 + Math.floor(Math.random() * 3);
      for (let p = 0; p < np; p++) { const side = Math.floor(Math.random() * 4); let px, pz; if (side === 0) { px = ox + 0.6 + Math.random() * 0.8; pz = oz + 2.5 + Math.random() * (BD - 5); } else if (side === 1) { px = ox + BW - 1.4 + Math.random() * 0.8; pz = oz + 2.5 + Math.random() * (BD - 5); } else if (side === 2) { px = ox + 2.5 + Math.random() * (BW - 5); pz = oz + 0.6 + Math.random() * 0.8; } else { px = ox + 2.5 + Math.random() * (BW - 5); pz = oz + BD - 1.4 + Math.random() * 0.8; } swallowables.push(mkPerson(px, pz)); }
    }
    if (isPark) { const bo = BLOCK_ORIGINS[bi]; for (let p = 0; p < 4 + Math.floor(Math.random() * 3); p++) { swallowables.push(mkPerson(bo.ox + 2.8 + Math.random() * (BW - 5.6), bo.oz + 2.8 + Math.random() * (BD - 5.6))); } }
  });
  ROAD_CX.forEach(rx => ROAD_CZ.forEach(rz => { if (Math.random() > 0.52) { const n = 2 + Math.floor(Math.random() * 4); for (let c = 0; c < n; c++) swallowables.push(mkCone(rx + (Math.random() - 0.5) * ROAD_WIDTH * 0.58, rz + (Math.random() - 0.5) * ROAD_WIDTH * 0.58)); } }));
}

// ── Build Blocks ─────────────────────────────────────────
function buildBlocks() {
  BLOCK_ORIGINS.forEach(({ ox, oz }, i) => {
    const row = Math.floor(i / GRID_COLS), col = i % GRID_COLS;
    if (_PARK_RC.has(`${row},${col}`)) { PARK_BLOCK_IDX.add(i); makePark(ox, oz); }
    else placeBuildingsInBlock(ox, oz);
  });
}

// ── Hole Visual ──────────────────────────────────────────
function mkHoleVis(hexCol) {
  const g = new THREE.Group(); g.renderOrder = 999;

  // Depth mask — hides road markings and ground details under the hole
  const maskMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
  const maskDisc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 52), maskMat);
  maskDisc.rotation.x = -Math.PI / 2; maskDisc.position.y = 0.15; maskDisc.renderOrder = 990; g.add(maskDisc);

  // Shadow
  const shadowM = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.7, depthWrite: false });
  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(1.28, 52), shadowM);
  shadowDisc.rotation.x = -Math.PI / 2; shadowDisc.position.y = 0.16; shadowDisc.renderOrder = 991; g.add(shadowDisc);

  // Outer dark gradient ring (event horizon)
  const outerGradM = new THREE.MeshBasicMaterial({ color: 0x0a0014, transparent: true, opacity: 0.5, depthWrite: false });
  const outerGrad = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.15, 52), outerGradM);
  outerGrad.rotation.x = -Math.PI / 2; outerGrad.position.y = 0.17; outerGrad.renderOrder = 993; g.add(outerGrad);

  // Main black disc
  const discM = new THREE.MeshBasicMaterial({ color: 0x000000, depthWrite: true });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 52), discM);
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.18; disc.renderOrder = 994; g.add(disc);

  // Inner depth illusion rings
  const innerRings = [];
  for (let i = 0; i < 3; i++) {
    const ir = 0.3 + i * 0.2, or = ir + 0.15;
    const irm = new THREE.MeshBasicMaterial({ color: 0x050510, transparent: true, opacity: 0.4 - i * 0.1, depthWrite: false });
    const irMesh = new THREE.Mesh(new THREE.RingGeometry(ir, or, 40), irm);
    irMesh.rotation.x = -Math.PI / 2; irMesh.position.y = 0.19 + i * 0.002; irMesh.renderOrder = 995; g.add(irMesh);
    innerRings.push(irMesh);
  }

  // Color edge ring
  const eM = new THREE.MeshBasicMaterial({ color: hexCol, depthWrite: false });
  const edge = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.14, 44), eM);
  edge.rotation.x = -Math.PI / 2; edge.position.y = 0.20; edge.renderOrder = 996; g.add(edge);

  // Glow pulse ring
  const gM = new THREE.MeshBasicMaterial({ color: hexCol, transparent: true, opacity: 0.08, depthWrite: false });
  const glow = new THREE.Mesh(new THREE.RingGeometry(1.14, 1.62, 40), gM);
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.17; glow.renderOrder = 991; g.add(glow);

  // Swirl rings
  const swirls = [];
  const _nSwirls = IS_MOBILE ? 1 : 2;
  for (let s = 0; s < _nSwirls; s++) {
    const r1 = 0.12 + s * 0.19, r2 = r1 + 0.12;
    const sm = new THREE.MeshBasicMaterial({ color: 0x080818, transparent: true, opacity: 0.7 - s * 0.12, depthWrite: false });
    const sr = new THREE.Mesh(new THREE.RingGeometry(r1, r2, IS_MOBILE ? 28 : 40), sm);
    sr.rotation.x = -Math.PI / 2; sr.position.y = 0.21 + s * 0.003; sr.renderOrder = 997 + s; g.add(sr);
    swirls.push(sr);
  }

  // Frenzy ring
  const frenzyM = new THREE.MeshBasicMaterial({ color: 0x00ff88, transparent: true, opacity: 0, depthWrite: false });
  const frenzyRing = new THREE.Mesh(new THREE.RingGeometry(1.14, 1.28, 40), frenzyM);
  frenzyRing.rotation.x = -Math.PI / 2; frenzyRing.position.y = 0.21; frenzyRing.renderOrder = 999; g.add(frenzyRing);

  // Magnet ring
  const magnetM = new THREE.MeshBasicMaterial({ color: 0x00eeff, transparent: true, opacity: 0, depthWrite: false });
  const magnetRing = new THREE.Mesh(new THREE.RingGeometry(1.28, 1.40, 40), magnetM);
  magnetRing.rotation.x = -Math.PI / 2; magnetRing.position.y = 0.20; magnetRing.renderOrder = 999; g.add(magnetRing);

  // Boost glow ring
  const boostGlowM = new THREE.MeshBasicMaterial({ color: 0xff6a00, transparent: true, opacity: 0, depthWrite: false });
  const boostGlowRing = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.14, 40), boostGlowM);
  boostGlowRing.rotation.x = -Math.PI / 2; boostGlowRing.position.y = 0.22; boostGlowRing.renderOrder = 999; g.add(boostGlowRing);

  // Point light
  const glowLight = new THREE.PointLight(hexCol, IS_MOBILE ? 0 : 1.2, 12);
  glowLight.position.set(0, 0.6, 0); g.add(glowLight);

  scene.add(g);
  return { group: g, shadowM, discM, eM, gM, swirls, wisps: [], frenzyRing, frenzyM, magnetRing, magnetM, boostGlowRing, boostGlowM, glowLight, disc, edge, pulse: glow, pM: gM, innerRings, maskDisc, aura: null, auraM: null, sing: { rotation: { y: 0 } } };
}

function animHoleVis(v, frenzyActive, boostActive, magnetActive) {
  const t = Date.now();
  v.swirls.forEach((s, i) => { s.rotation.z += 0.024 * (i % 2 === 0 ? 1 : -1); });
  // Inner depth rings rotate slowly for depth illusion
  if (v.innerRings) v.innerRings.forEach((ir, i) => { ir.rotation.z += 0.006 * (i % 2 === 0 ? 1 : -1); });
  v.gM.opacity = 0.05 + Math.sin(t * 0.003) * 0.03;
  v.shadowM.opacity = 0.48 + Math.sin(t * 0.002) * 0.06;
  v.glowLight.intensity = IS_MOBILE ? 0 : 0.9 + Math.sin(t * 0.006) * 0.25;
  v.frenzyM.opacity = frenzyActive ? (0.45 + Math.sin(t * 0.016) * 0.2) : Math.max(0, v.frenzyM.opacity - 0.05);
  v.magnetM.opacity = magnetActive ? (0.5 + Math.sin(t * 0.013) * 0.25) : Math.max(0, v.magnetM.opacity - 0.05);
  v.boostGlowM.opacity = boostActive ? (0.5 + Math.sin(t * 0.02) * 0.25) : Math.max(0, v.boostGlowM.opacity - 0.06);
  if (frenzyActive) v.frenzyRing.rotation.z += 0.025;
  if (boostActive) v.boostGlowRing.rotation.z -= 0.018;
}

let _fontReady = false;
document.fonts.load('bold 26px Orbitron').then(() => { _fontReady = true; });
function mkLabel(name, css) { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 72; const c = cv.getContext('2d'); c.clearRect(0, 0, 256, 72); const tex = new THREE.CanvasTexture(cv); const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })); sp.scale.set(7.5, 2.1, 1); scene.add(sp); const lbl = { sprite: sp, cv, ctx: c, tex, css, name, _level: 1 }; if (_fontReady) drawLbl(lbl, name, 1); else document.fonts.ready.then(() => { _fontReady = true; drawLbl(lbl, lbl.name, lbl._level); }); return lbl; }
function drawLbl(lbl, name, level) { lbl._level = level; const c = lbl.ctx; c.clearRect(0, 0, 256, 72); c.fillStyle = 'rgba(0,0,0,.58)'; c.beginPath(); if (c.roundRect) c.roundRect(6, 2, 244, 68, 34); else c.rect(6, 2, 244, 68); c.fill(); c.shadowColor = '#000'; c.shadowBlur = 9; c.textAlign = 'center'; c.font = 'bold 17px Orbitron,monospace'; c.fillStyle = 'rgba(255,255,255,.62)'; c.fillText('LVL ' + level, 128, 24); c.font = 'bold 26px Orbitron,monospace'; c.fillStyle = lbl.css; c.fillText(name, 128, 58); lbl.tex.needsUpdate = true; }

// ── Particles ────────────────────────────────────────────
const pGeo = new THREE.SphereGeometry(0.1, 5, 4);
const pRingGeo = new THREE.RingGeometry(0.55, 0.82, 28);
const pShardGeo = new THREE.BoxGeometry(0.08, 0.08, 0.32);
const _pMats = {};
function pMat(col) { if (!_pMats[col]) _pMats[col] = new THREE.MeshBasicMaterial({ color: col, transparent: true }); return _pMats[col]; }
function addParticle(geo, mat, x, y, z, opts = {}) {
  if (pPool.length >= CFG.MAX_PARTICLES) return;
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts.rx || opts.ry || opts.rz) m.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
  scene.add(m);
  pPool.push({
    mesh: m,
    vx: opts.vx || 0,
    vz: opts.vz || 0,
    vy: opts.vy || 0,
    life: opts.life || 1,
    decay: opts.decay || 0.03,
    spinX: opts.spinX || 0,
    spinY: opts.spinY || 0,
    spinZ: opts.spinZ || 0,
    growth: opts.growth || 0,
    gravity: opts.gravity ?? 0.006,
    kind: opts.kind || 'orb',
    baseScale: opts.baseScale || 1,
  });
}
function burst(x, z, col, n = 15) {
  if (pPool.length >= CFG.MAX_PARTICLES) return;
  n = Math.min(n, CFG.MAX_PARTICLES - pPool.length);
  const mat = pMat(col);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 0.07 + Math.random() * 0.22;
    addParticle(pGeo, mat, x, 0.3 + Math.random() * 0.6, z, {
      vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 0.09 + Math.random() * 0.18,
      decay: 0.026 + Math.random() * 0.04, growth: 0.02, baseScale: 0.55 + Math.random() * 0.35,
    });
  }
}
function ringBurst(x, z, col, n = 22) {
  if (pPool.length >= CFG.MAX_PARTICLES) return;
  n = Math.min(n, CFG.MAX_PARTICLES - pPool.length);
  const mat = pMat(col);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, s = 0.16 + Math.random() * 0.14;
    addParticle(pGeo, mat, x, 0.5 + Math.random() * 0.5, z, {
      vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 0.14 + Math.random() * 0.18,
      decay: 0.016 + Math.random() * 0.022, growth: 0.035, baseScale: 0.8 + Math.random() * 0.45,
    });
  }
  const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  addParticle(pRingGeo, ringMat, x, 0.18, z, {
    rx: -Math.PI / 2, decay: 0.06, growth: 0.18, gravity: 0, kind: 'ring', baseScale: 0.65,
  });
}
function starburst(x, z, col) {
  if (pPool.length >= CFG.MAX_PARTICLES) return;
  const n = Math.min(24, CFG.MAX_PARTICLES - pPool.length);
  const mat = pMat(col);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, s = 0.12 + Math.random() * 0.18;
    addParticle(pGeo, mat, x, 0.5 + Math.random(), z, {
      vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 0.12 + Math.random() * 0.2,
      decay: 0.016 + Math.random() * 0.022, growth: 0.03, baseScale: 0.75 + Math.random() * 0.4,
    });
  }
}
function impactBurst(x, z, col, power = 1) {
  const shardMat = pMat(col);
  const shards = Math.min(10 + Math.floor(power * 6), CFG.MAX_PARTICLES - pPool.length);
  for (let i = 0; i < shards; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 0.14 + Math.random() * 0.24 * power;
    addParticle(pShardGeo, shardMat, x, 0.28 + Math.random() * 0.45, z, {
      vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 0.12 + Math.random() * 0.16,
      decay: 0.02 + Math.random() * 0.018, spinX: Math.random() * 0.25, spinY: Math.random() * 0.25, spinZ: Math.random() * 0.25,
      growth: 0.012, baseScale: 0.85 + Math.random() * 0.5,
    });
  }
  ringBurst(x, z, col, Math.min(12 + Math.floor(power * 8), 26));
}
function tickParticles() {
  for (let i = pPool.length - 1; i >= 0; i--) {
    const p = pPool[i];
    p.mesh.position.x += p.vx;
    p.mesh.position.y += p.vy;
    p.mesh.position.z += p.vz;
    p.vy -= p.gravity;
    p.mesh.rotation.x += p.spinX;
    p.mesh.rotation.y += p.spinY;
    p.mesh.rotation.z += p.spinZ;
    p.life -= p.decay;
    p.mesh.material.opacity = Math.max(0, p.life * (p.kind === 'ring' ? 0.9 : 1));
    const sc = p.baseScale + (1 - p.life) * (p.kind === 'ring' ? 1.8 : 0.9) + p.growth;
    p.mesh.scale.setScalar(sc);
    if (p.life <= 0) { scene.remove(p.mesh); pPool.splice(i, 1); }
  }
}

// ── Absorption ───────────────────────────────────────────
function tickAbsorbing() {
  for (let i = absorbingObjs.length - 1; i >= 0; i--) {
    const obj = absorbingObjs[i];
    if (!obj._absorbT) obj._absorbT = 0;
    obj._absorbT += 0.048;
    const t = Math.min(obj._absorbT, 1);
    const h = obj._absorbHole;
    const dx = h.x - obj.mesh.position.x;
    const dz = h.z - obj.mesh.position.z;
    const dist = Math.max(0.001, Math.hypot(dx, dz));
    const orbit = 0.35 * (1 - t);
    const swirlA = t * Math.PI * 5 + (obj._absorbRx || 0);
    const tx = h.x + Math.cos(swirlA) * orbit;
    const tz = h.z + Math.sin(swirlA) * orbit;
    const pullStr = 0.08 + t * 0.34;
    obj.mesh.position.x += (tx - obj.mesh.position.x) * pullStr;
    obj.mesh.position.z += (tz - obj.mesh.position.z) * pullStr;
    obj.mesh.position.y -= t * 0.24 + 0.05;
    obj.mesh.rotation.x += obj._absorbRx || 0.036;
    obj.mesh.rotation.z += obj._absorbRz || 0.026;
    obj.mesh.rotation.y += 0.05 + t * 0.04;
    const sc = Math.max(0.02, 1 - t * 0.96);
    obj.mesh.scale.setScalar(sc);
    if (Math.random() > 0.72 && pPool.length < CFG.MAX_PARTICLES && dist < h.radius * 4) {
      const col = h.hex || 0xffffff;
      addParticle(pGeo, pMat(col), obj.mesh.position.x, Math.max(0.12, obj.mesh.position.y + 0.15), obj.mesh.position.z, {
        vx: -dx / dist * (0.04 + Math.random() * 0.03),
        vz: -dz / dist * (0.04 + Math.random() * 0.03),
        vy: 0.02 + Math.random() * 0.05,
        decay: 0.045 + Math.random() * 0.02,
        growth: 0.015,
        gravity: 0.002,
        baseScale: 0.35 + Math.random() * 0.2,
      });
    }
    if (t >= 1 || obj.mesh.position.y < -7) {
      impactBurst(h.x, h.z, h.hex || 0xffffff, Math.min(1.8, Math.max(0.6, obj.size * 0.35)));
      try { if (obj.type === 'building') city.remove(obj.mesh); else scene.remove(obj.mesh); } catch (e) {}
      absorbingObjs.splice(i, 1);
    }
  }
}

// ── Building Clip ────────────────────────────────────────
const _clipCache = new Map();
function restoreClippedObject(obj) {
  if (!obj?.mesh) return;
  obj.mesh.traverse(ch => {
    if (!ch.isMesh) return;
    if (!ch._clipBaseMat) ch._clipBaseMat = ch._oM || ch.material;
    const restoreMat = obj._ghost
      ? (ch._gM || ch._oM || ch._clipBaseMat || ch.material)
      : (ch._oM || ch._clipBaseMat || ch.material);
    ch.material = restoreMat;
    delete ch._clipMat;
    delete ch._clipSourceMat;
  });
  _clipCache.delete(obj);
}

function applyClippedObject(obj, fade) {
  if (!obj?.mesh) return;
  _clipCache.set(obj, true);
  obj.mesh.traverse(ch => {
    if (!ch.isMesh) return;
    if (!ch._clipBaseMat) ch._clipBaseMat = ch._oM || ch.material;
    const sourceMat = obj._ghost
      ? (ch._gM || ch.material)
      : (ch._oM || ch._clipBaseMat || ch.material);
    if (!ch._clipMat || ch._clipSourceMat !== sourceMat) {
      ch._clipSourceMat = sourceMat;
      ch._clipMat = sourceMat.clone();
    }
    ch.material = ch._clipMat;
    const baseOpacity = sourceMat.opacity !== undefined ? (sourceMat.opacity || 1) : 1;
    const baseTransparent = sourceMat.transparent || false;
    ch.material.transparent = true;
    ch.material.opacity = Math.max(0.08, baseOpacity * (1 - fade * 0.88));
    if (!baseTransparent && ch.material.opacity >= 0.999) ch.material.transparent = false;
    ch.material.needsUpdate = true;
  });
}

function tickBuildingClip() {
  if (!player || !player.alive) return;
  const px = player.x, pz = player.z, pr = player.radius;
  for (const b of bldgSW) {
    if (!b.alive) continue;
    const body = b.mesh.children[0];
    const bodyW = body?.geometry?.parameters?.width || 8;
    const bodyD = body?.geometry?.parameters?.depth || 8;
    const bw2 = bodyW * 0.5;
    const bd2 = bodyD * 0.5;
    const dx = px - b.x, dz = pz - b.z;
    const insideX = Math.max(0, pr - Math.max(0, Math.abs(dx) - bw2));
    const insideZ = Math.max(0, pr - Math.max(0, Math.abs(dz) - bd2));
    const overlap = (insideX * insideZ) / (pr * pr * Math.PI);
    const fade = Math.min(1, overlap * 5);
    const centerInside = Math.abs(dx) <= bw2 && Math.abs(dz) <= bd2;
    const shouldFade = b.size > pr * 1.08 && centerInside && fade >= 0.18;
    if (!shouldFade) {
      if (_clipCache.has(b)) restoreClippedObject(b);
      continue;
    }
    applyClippedObject(b, fade);
  }
}

// ── Hole State ───────────────────────────────────────────
const SAVE = loadSave();
function mkHole(x, z, hex, css, name, isP) { return { x, z, radius: 1.5, vx: 0, vz: 0, hex, css, name, isPlayer: isP, level: 1, _lastLblLevel: 0, score: 0, vis: mkHoleVis(hex), lbl: mkLabel(name, css), alive: true, aiDir: Math.random() * Math.PI * 2, aiTimer: 60, aiState: 'seek', aiStateTimer: 180, boostActive: false, boostTimer: 0, boostCd: 0, magnetActive: false, magnetTimer: 0, magnetCd: 0, frenzyActive: false, frenzyTimer: 0, frenCd: 0, objectsEaten: 0 }; }

function getLvl(r) { for (let l = CFG.LVL_R.length - 1; l >= 0; l--) if (r >= CFG.LVL_R[l]) return l + 1; return 1; }

function initHoles() {
  if (player) { scene.remove(player.vis.group); scene.remove(player.lbl.sprite); }
  if (enemies) enemies.forEach(e => { scene.remove(e.vis.group); scene.remove(e.lbl.sprite); });
  const sk = SKINS.find(s => s.id === SAVE.skin) || SKINS[0];
  player = mkHole(0, 0, sk.hex, sk.css, 'Player', true);
  playerScore = 0; playerCoins = 0;
  enemies = [];
  const n = gameMode === 'battle' ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, r = 45 + Math.random() * 20;
    const e = mkHole(Math.cos(a) * r, Math.sin(a) * r, AI_HEX[i % 8], AI_CSS[i % 8], AI_NAMES[i % 8], false);
    e.radius = _enemyStartRadius + i * 0.09;
    enemies.push(e);
  }
}

// ── Physics ──────────────────────────────────────────────
const gHintEl_ref = () => $('gHint');
const PHYS = {
  SUCT_NORMAL_BASE: 0.55, SUCT_NORMAL_OBJ: 1.1,
  SUCT_MAG_MULT: 6.0,
  PULL_NORMAL: 0.042, PULL_MAGNET: 0.28,
  GROW_RATE: 0.062, GROW_MAX_FRAC: 0.08,
  INERTIA: { building: 5.8, bigtree: 2.8, hut: 3.8, fountain: 4.2, statue: 2.2, car: 1.8, movingcar: 1.8, dumpster: 1.6, stall: 1.8, default: 1.0 },
  FRICTION_NORMAL: 0.78, FRICTION_HEAVY: 0.68,
};
function suctionRadius(h, obj) { if (h.magnetActive) return h.radius * PHYS.SUCT_MAG_MULT; return h.radius + PHYS.SUCT_NORMAL_BASE + obj.size * PHYS.SUCT_NORMAL_OBJ; }
function inertia(obj) { return PHYS.INERTIA[obj.type] || PHYS.INERTIA.default; }
function friction(obj) { const heavy = obj.type === 'building' || obj.type === 'bigtree' || obj.type === 'hut' || obj.type === 'fountain' || obj.type === 'statue'; return heavy ? PHYS.FRICTION_HEAVY : PHYS.FRICTION_NORMAL; }

function tickPhysics(h, dx, dz, spd, drag) {
  if (!h.alive) return;
  const inputLen = Math.hypot(dx, dz) || 1;
  const ndx = dx / inputLen;
  const ndz = dz / inputLen;
  const sizeT = Math.min(1, Math.max(0, (h.radius - 1.5) / 18));
  const sizeSpeedMul = 1 - sizeT * 0.24;
  const baseSpd = h.boostActive ? CFG.BOOST_SPD : spd;
  const eSpd = baseSpd * sizeSpeedMul;
  h.vx += ndx * eSpd; h.vz += ndz * eSpd;
  h.vx *= drag; h.vz *= drag;
  const mxS = eSpd * 3.1;
  const cs = Math.sqrt(h.vx * h.vx + h.vz * h.vz);
  if (cs > mxS) { h.vx = h.vx / cs * mxS; h.vz = h.vz / cs * mxS; }
  const bound = WORLD_SIZE - h.radius;
  h.x = Math.max(-bound, Math.min(bound, h.x + h.vx));
  h.z = Math.max(-bound, Math.min(bound, h.z + h.vz));
  h.vis.group.position.set(h.x, 0, h.z);
  h.vis.group.scale.setScalar(h.radius);
  animHoleVis(h.vis, h.frenzyActive, h.boostActive, h.magnetActive);
  h.lbl.sprite.position.set(h.x, h.radius * 2.8 + 2.2, h.z);
  const dt = 1 / 60;
  if (h.boostActive) { h.boostTimer -= dt; if (h.boostTimer <= 0) { h.boostActive = false; if (h.isPlayer) playBoostExpiry(); } } if (h.boostCd > 0) h.boostCd -= dt;
  if (h.magnetActive) { h.magnetTimer -= dt; if (h.magnetTimer <= 0) { h.magnetActive = false; if (h.isPlayer) playMagnetExpiry(); } } if (h.magnetCd > 0) h.magnetCd -= dt;
  if (h.frenzyActive) { h.frenzyTimer -= dt; if (h.frenzyTimer <= 0) { h.frenzyActive = false; if (h.isPlayer) playFrenzyExpiry(); } } if (h.frenCd > 0) h.frenCd -= dt;
  let anyGhost = false;
  const eatMult = h.frenzyActive ? 2.0 : 1.0;
  const eatR = h.radius * 0.92 * eatMult;
  const maxCullR = h.magnetActive ? h.radius * PHYS.SUCT_MAG_MULT + 8 : h.radius + PHYS.SUCT_NORMAL_BASE + 14;
  const allSW = _allSWCache;
  for (const obj of allSW) {
  if (!obj.alive) continue;
  const dx2 = obj.x - h.x, dz2 = obj.z - h.z;
  const distSq = dx2 * dx2 + dz2 * dz2;
  
  // FIX: If the object is far away, make sure it's not a ghost anymore before continuing
  if (distSq > maxCullR * maxCullR) {
    if (h.isPlayer && obj._ghost) ghostify(obj, false);
    continue;
  }
    const dist = Math.sqrt(distSq);
    const tooSmall = h.radius < obj.size * 0.88;
    const near = dist < h.radius * 4 + obj.size * 2;
    if (h.isPlayer) {
      if (tooSmall && near) {
        ghostify(obj, true);
        anyGhost = true;
      } else {
        ghostify(obj, false);
      }
    }
    if (tooSmall) continue;
    if (dist < eatR) { eatObj(h, obj); continue; }
    const sR = suctionRadius(h, obj);
    if (dist >= sR) continue;
    const t = Math.max(0, (sR - dist) / (sR - eatR + 0.01));
    const pullStr = (h.magnetActive ? PHYS.PULL_MAGNET : PHYS.PULL_NORMAL) * t * t / inertia(obj);
    const invDist = 1 / Math.max(dist, 0.1);
    obj.velX += (-dx2) * invDist * pullStr;
    obj.velZ += (-dz2) * invDist * pullStr;
  }
  for (const obj of swallowables) { if (!obj.alive) continue; const spd2 = Math.abs(obj.velX) + Math.abs(obj.velZ); if (spd2 < 0.0008) { obj.velX = 0; obj.velZ = 0; continue; } const fr = friction(obj); obj.x += obj.velX; obj.z += obj.velZ; obj.mesh.position.x = obj.x; obj.mesh.position.z = obj.z; if (spd2 > 0.01) obj.mesh.position.y = Math.max(-1.5, obj.mesh.position.y - 0.015); obj.velX *= fr; obj.velZ *= fr; }
  for (const car of movingCars) { if (!car.alive) continue; const spd2 = Math.abs(car.velX) + Math.abs(car.velZ); if (spd2 < 0.0008) { car.velX = 0; car.velZ = 0; continue; } car.x += car.velX * 0.35; car.z += car.velZ * 0.35; car.velX *= PHYS.FRICTION_NORMAL; car.velZ *= PHYS.FRICTION_NORMAL; }
  const gHintEl = gHintEl_ref();
  if (h.isPlayer && anyGhost && gHintEl) { gHintEl.style.display = 'block'; ghostTimer = 220; }
  const allH = [player, ...enemies].filter(o => o !== h && o.alive);
  for (const other of allH) { const d = Math.hypot(other.x - h.x, other.z - h.z); if (d < h.radius * 0.8 && h.radius > other.radius * 1.18) eatHole(h, other); }
  const nl = getLvl(h.radius);
  if (h.isPlayer && nl > h.level) { h.level = nl; onLevelUp(nl); } else h.level = nl;
  if (h.level !== h._lastLblLevel) { drawLbl(h.lbl, h.name, h.level); h._lastLblLevel = h.level; }
}

function eatObj(h, obj) { obj.alive = false; const isLarge = obj.size >= CFG.ABSORB_MIN_SIZE; if (isLarge && absorbingObjs.length < CFG.MAX_ABSORBING) { obj._absorbT = 0; obj._absorbHole = h; obj._absorbRx = (Math.random() - 0.5) * 0.09; obj._absorbRz = (Math.random() - 0.5) * 0.07; absorbingObjs.push(obj); impactBurst(obj.x, obj.z, h.hex, Math.min(1.2, Math.max(0.45, obj.size * 0.22))); } else { impactBurst(obj.x, obj.z, h.hex, Math.min(1.5, Math.max(0.4, obj.size * 0.28))); try { if (obj.type === 'building') city.remove(obj.mesh); else scene.remove(obj.mesh); } catch (e) {} } const rawGrow = obj.size * PHYS.GROW_RATE; const capGrow = h.radius * PHYS.GROW_MAX_FRAC; h.radius = Math.min(26, h.radius + Math.min(rawGrow, capGrow)); h.objectsEaten++; const now = Date.now(); if (h.isPlayer) { if (now - _lastEatTime < 900) _comboCount = Math.min(_comboCount + 1, 10); else _comboCount = 1; _lastEatTime = now; } const comboMult = h.isPlayer ? 1 + (_comboCount - 1) * 0.18 : 1; const pts = Math.floor(obj.pts * comboMult), coins = Math.max(1, Math.floor(pts * 0.5)); if (h.isPlayer) { playerScore += pts; playerCoins += coins; SAVE.coins += coins; persistSave(SAVE); if (pts >= 8 || isLarge) bumpScore(); else { const el = $('scoreV'); if (el) el.textContent = String(playerScore); } if (_comboCount >= 3) showToast(`🔥 x${_comboCount} COMBO! +${pts}`); if (_comboCount >= 2) showComboPop(pts, 1 + (_comboCount - 1) * 0.18); if (isLarge) { ringBurst(obj.x, obj.z, 0xffd200, Math.min(28, obj.size * 5 | 0)); playBigEat(); haptic(obj.size > 3 ? [40, 20, 40] : [25]); if (obj.size > 2.2) cameraShake(Math.min(0.6, obj.size * 0.09)); } else { burst(obj.x, obj.z, 0xffd200, 10); playEat(); } } else { h.score += pts; burst(obj.x, obj.z, h.hex, isLarge ? 12 : 5); } }
function eatHole(h, other) { other.alive = false; scene.remove(other.vis.group); scene.remove(other.lbl.sprite); h.radius = Math.min(26, h.radius + other.radius * 0.5); starburst(other.x, other.z, h.hex); impactBurst(other.x, other.z, h.hex, 1.9); if (h.isPlayer) { playerScore += 100; playerCoins += 20; SAVE.coins += 20; persistSave(SAVE); bumpScore(); showToast('💥 Enemy devoured! +100'); cameraShake(0.55); haptic([50, 30, 80]); } if (other.isPlayer && !h.isPlayer) onDeath(h.name); if (gameMode === 'battle') { const rem = [player, ...enemies].filter(e => e.alive); if (rem.length === 1) { rem[0].isPlayer ? showEnd('VICTORY!') : onDeath(rem[0].name); } } }
function onLevelUp(lv) { const f = $('lvlFlash'); if (f) { f.querySelector('.flash-text').textContent = 'LEVEL ' + lv + '!'; f.classList.remove('act'); void f.offsetWidth; f.classList.add('act'); } showToast('⬆️ Level ' + lv + '!'); burst(player.x, player.z, player.hex, 32); playLevel(); haptic([60, 30, 60, 30, 80]); if (gameMode === 'freeplay' && lv >= 11) { setTimeout(() => showEnd('🏆 MAX LEVEL!'), 600); } }

// ── AI ───────────────────────────────────────────────────
function tickAI(e) {
  if (!e.alive) return;
  e.aiTimer--;
  e.aiStateTimer--;
  if (e.aiStateTimer <= 0) {
    e.aiStateTimer = 95 + Math.floor(Math.random() * 155);
    const pd = Math.hypot(player.x - e.x, player.z - e.z);
    const canBulldozePlayer = e.radius > player.radius * 1.22;
    const playerIsThreat = player.radius > e.radius * 1.18;
    if (playerIsThreat && pd < 58) e.aiState = 'flee';
    else if (canBulldozePlayer && pd < 28 && Math.random() > 0.45) e.aiState = 'hunt';
    else e.aiState = Math.random() > 0.72 ? 'hunt' : 'seek';

    if (e.boostCd <= 0 && Math.random() > 0.88) { e.boostActive = true; e.boostTimer = CFG.BOOST_DUR * 0.8; e.boostCd = CFG.BOOST_CD + 3; }
    if (e.magnetCd <= 0 && Math.random() > 0.95) { e.magnetActive = true; e.magnetTimer = CFG.MAG_DUR * 0.75; e.magnetCd = CFG.MAG_CD + 4; }
    if (e.frenCd <= 0 && Math.random() > 0.975) { e.frenzyActive = true; e.frenzyTimer = CFG.FREN_DUR * 0.7; e.frenCd = CFG.FREN_CD + 5; }
  }
  if (e.aiTimer <= 0) {
    e.aiTimer = 36 + Math.floor(Math.random() * 56);
    if (e.aiState === 'flee') {
      let fx = 0, fz = 0;
      [player, ...enemies].filter(o => o !== e && o.alive && o.radius > e.radius * 1.08).forEach(t => {
        const d = Math.max(Math.hypot(t.x - e.x, t.z - e.z), 1);
        const w = e.radius / d;
        fx += (e.x - t.x) * w;
        fz += (e.z - t.z) * w;
      });
      if (fx || fz) {
        const l = Math.sqrt(fx * fx + fz * fz);
        e.aiDir = Math.atan2(fz / l, fx / l);
      } else e.aiDir += Math.random() * 1.8 - 0.9;
    } else if (e.aiState === 'hunt') {
      const tgts = [player, ...enemies].filter(o => o !== e && o.alive && e.radius > o.radius * 1.16);
      if (tgts.length) {
        let best = null, bv = -1;
        tgts.forEach(t => {
          const d = Math.hypot(t.x - e.x, t.z - e.z);
          if (d > 34) return;
          const v = t.radius / Math.max(d, 1);
          if (v > bv) { bv = v; best = t; }
        });
        if (best) {
          const leadJitter = (Math.random() - 0.5) * 0.55;
          e.aiDir = Math.atan2(best.z - e.z, best.x - e.x) + leadJitter;
        } else e.aiState = 'seek';
      } else e.aiState = 'seek';
    } else {
      const allSW = _allSWCache;
      let best = null, bv = -1;
      allSW.forEach(o => {
        if (!o.alive || e.radius < o.size * 0.88) return;
        const d = Math.hypot(o.x - e.x, o.z - e.z);
        const v = o.pts / Math.max(d, 1);
        if (v > bv) { bv = v; best = o; }
      });
      if (best) e.aiDir = Math.atan2(best.z - e.z, best.x - e.x);
      else e.aiDir += (Math.random() - 0.5) * 1.8;
    }
  }
  tickPhysics(e, Math.cos(e.aiDir), Math.sin(e.aiDir), CFG.AI_SPD, CFG.AI_DRG);
}

// ── Input ────────────────────────────────────────────────
const keys = {};
let _touchDX = 0, _touchDZ = 0, _touchActive = false;
let _touchStartX = 0, _touchStartY = 0, _touchId = null;

function isTouchOnUI(target) {
  return target.closest && target.closest('#abilBar,#topBar,#quitDialog,#toast,.game-screen') !== null;
}

function setupInput() {
  window.addEventListener('keydown', e => { keys[e.code] = true; if (!gameRunning) return; if (e.code === 'KeyQ') doBoost(); if (e.code === 'KeyE') doMagnet(); if (e.code === 'KeyR') doFrenzy(); if (e.code === 'Escape') { const btn = $('btnMenuBack'); if (btn) btn.click(); } });
  window.addEventListener('keyup', e => keys[e.code] = false);

  document.addEventListener('touchstart', e => {
    for (const t of e.changedTouches) {
      if (isTouchOnUI(t.target)) continue;
      if (_touchId !== null) continue;
      _touchId = t.identifier;
      _touchStartX = t.clientX;
      _touchStartY = t.clientY;
      _touchActive = true;
      _touchDX = 0; _touchDZ = 0;
      e.preventDefault();
      break;
    }
  }, { passive: false });

  document.addEventListener('touchmove', e => {
    for (const t of e.changedTouches) {
      if (t.identifier !== _touchId) continue;
      const rawDX = t.clientX - _touchStartX;
      const rawDZ = t.clientY - _touchStartY;
      const len = Math.sqrt(rawDX * rawDX + rawDZ * rawDZ);
      const deadzone = 8;
      if (len < deadzone) { _touchDX = 0; _touchDZ = 0; }
      else { const scale = Math.min(1.0, (len - deadzone) / 40); _touchDX = (rawDX / len) * scale; _touchDZ = (rawDZ / len) * scale; }
      e.preventDefault();
      break;
    }
  }, { passive: false });

  document.addEventListener('touchend', e => {
    for (const t of e.changedTouches) {
      if (t.identifier !== _touchId) continue;
      _touchId = null;
      _touchActive = false;
      _touchDX = 0; _touchDZ = 0;
      break;
    }
  });

  document.addEventListener('touchcancel', () => {
    _touchId = null; _touchActive = false; _touchDX = 0; _touchDZ = 0;
  });
}

function getInput() {
  if (_touchActive) return { dx: _touchDX, dz: _touchDZ };
  let dx = 0, dz = 0;
  if (keys['ArrowLeft'] || keys['KeyA']) dx = -1;
  if (keys['ArrowRight'] || keys['KeyD']) dx = 1;
  if (keys['ArrowUp'] || keys['KeyW']) dz = -1;
  if (keys['ArrowDown'] || keys['KeyS']) dz = 1;
  if (dx && dz) { dx *= 0.707; dz *= 0.707; }
  return { dx, dz };
}

// ── Camera ───────────────────────────────────────────────
function cameraShake(amt) { camShakeAmt = Math.max(camShakeAmt, amt); }
function tickCam() {
  if (player && player.alive) {
    const r = player.radius;
    // Aggressive log scaling for large holes — camera pulls out much more
    const scaleFactor = Math.log2(r + 1);
    const H = 26 + scaleFactor * 12;
    const Z = 22 + scaleFactor * 9;
    // Wider FOV for big holes — up to +18 degrees
    const targetFov = 52 + Math.min(r, 25) * 0.72;
    cam.fov += (targetFov - cam.fov) * 0.04;
    cam.updateProjectionMatrix();
    camTarget.set(player.x, H, player.z + Z);
    cam.position.lerp(camTarget, 0.07);
    cam.lookAt(player.x, 0, player.z);
  }
  if (camShakeAmt > 0.005) {
    cam.position.x += (Math.random() - 0.5) * camShakeAmt;
    cam.position.y += (Math.random() - 0.5) * camShakeAmt * 0.5;
    cam.position.z += (Math.random() - 0.5) * camShakeAmt;
    camShakeAmt *= 0.88;
  } else camShakeAmt = 0;
}

// ── HUD ──────────────────────────────────────────────────
function bumpScore() { const e = $('scoreV'); if (!e) return; e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); setTimeout(() => e.classList.remove('bump'), 150); }

function updateHUD() {
  if (!player) return;
  const scoreEl = $('scoreV'); if (scoreEl) scoreEl.textContent = String(playerScore);
  const coinEl = $('coinV'); if (coinEl) coinEl.textContent = String(playerCoins);
  const lvlEl = $('lvlNum'); if (lvlEl) lvlEl.textContent = String(player.level);
  const cr = CFG.LVL_R[player.level - 1] || 0, nr = CFG.LVL_R[player.level] || 26;
  const xpEl = $('xpB'); if (xpEl) xpEl.style.width = Math.min(100, ((player.radius - cr) / (nr - cr)) * 100) + '%';
  if (gameMode === 'time') {
    const mm = String(Math.floor(timeLeft / 60)).padStart(2, '0'), ss = String(timeLeft % 60).padStart(2, '0');
    const timerEl = $('timerV'); if (timerEl) timerEl.textContent = mm + ':' + ss;
    const timerPill = $('timerPill'); if (timerPill) timerPill.className = 'pill' + (timeLeft <= 10 ? ' urg' : '');
    const progEl = $('progFill'); if (progEl) progEl.style.width = ((1 - timeLeft / ROUND_TIME) * 100) + '%';
  } else if (gameMode === 'freeplay') {
    const timerEl = $('timerV'); if (timerEl) timerEl.textContent = 'FREE';
    const progEl = $('progFill'); if (progEl) progEl.style.width = Math.min(100, ((player.level - 1) / 10) * 100) + '%';
  } else {
    const al = [player, ...enemies].filter(e => e.alive).length;
    const timerEl = $('timerV'); if (timerEl) timerEl.textContent = al + ' LEFT';
    const progEl = $('progFill'); if (progEl) progEl.style.width = (Math.min(100, ((player.radius - 1.5) / 23) * 100)) + '%';
  }
  const gHintEl = gHintEl_ref();
  if (ghostTimer > 0) { ghostTimer--; if (!ghostTimer && gHintEl) gHintEl.style.display = 'none'; }
  const setCd = (id, cd, mx) => { const el = $(id); if (el) el.style.transform = `scaleY(${Math.max(0, Math.min(1, cd / mx))})`; };
  setCd('cdBoost', player.boostCd, CFG.BOOST_CD);
  setCd('cdMagnet', player.magnetCd, CFG.MAG_CD);
  setCd('cdTrail', player.frenCd, CFG.FREN_CD);

  const all = [{ name: 'Player', score: playerScore, me: true, css: player.css }, ...enemies.filter(e => e.alive).map(e => ({ name: e.name, score: e.score, me: false, css: e.css }))].sort((a, b) => b.score - a.score);
  const lbHash = all.map(e => e.name[0] + e.score).join('');
  if (lbHash !== _lastLbHash) {
    _lastLbHash = lbHash;
    const lbRows = $('lbRows');
    if (lbRows) {
      lbRows.innerHTML = all.slice(0, 6).map((en, i) => {
        const md = ['🥇', '🥈', '🥉'][i] || '#' + (i + 1);
        return `<div class="lb-row ${en.me ? 'me' : 'ai'}"><span style="display:flex;align-items:center;gap:3px"><span class="lb-dot" style="background:${en.css}"></span>${en.name.substring(0, 10)}</span><span>${en.score}</span></div>`;
      }).join('');
    }
  }
}

let tTm;
function showToast(msg) { const t = $('toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); clearTimeout(tTm); tTm = setTimeout(() => t.classList.remove('show'), 2000); }

function showComboPop(pts, combo) { if (!player || !player.alive) return; document.querySelectorAll('.combo-pop').forEach(e => e.remove()); const el = document.createElement('div'); el.className = 'combo-pop'; el.textContent = `+${pts}  ×${combo.toFixed(1)}`; document.body.appendChild(el); setTimeout(() => el.remove(), 950); }

// ── Death / End ──────────────────────────────────────────
function onDeath(killer) {
  if (!gameRunning) return; gameRunning = false; clearInterval(timerInterval); stopBGMusic();
  const isNewBest = playerScore > _bestScore; if (isNewBest) { _bestScore = playerScore; setBestScore(_bestScore); }
  const all = [{ name: 'Player', score: playerScore, me: true }, ...enemies.map(e => ({ name: e.name, score: e.score }))].sort((a, b) => b.score - a.score);
  const rank = all.findIndex(e => e.me) + 1;
  if (killer) {
    const killEnemy = enemies.find(e => e.name === killer);
    const calloutEl = $('deathCallout'); const calloutName = $('calloutName');
    if (calloutEl && calloutName) {
      $('calloutSub').textContent = '';
      calloutName.textContent = killer.toUpperCase() + ' DEVOURED YOU';
      calloutName.style.color = killEnemy ? killEnemy.css : '#ff3366';
      calloutEl.style.display = 'flex'; calloutEl.classList.add('show');
      cameraShake(1.2);
      setTimeout(() => { calloutEl.style.display = 'none'; calloutEl.classList.remove('show'); showDeathScreen(rank, isNewBest, killer); }, 2000);
    }
  } else showDeathScreen(rank, isNewBest, killer);
}

function showDeathScreen(rank, isNewBest, killer) {
  const dScore = $('dScore'); if (dScore) dScore.textContent = String(playerScore);
  const dRank = $('dRank'); if (dRank) dRank.textContent = '#' + rank;
  const dLevel = $('dLevel'); if (dLevel) dLevel.textContent = String(player.level);
  const dEaten = $('dEaten'); if (dEaten) dEaten.textContent = String(player.objectsEaten);
  const dMsg = $('dMsg'); if (dMsg) dMsg.textContent = killer ? `${killer} swallowed you whole!` : 'A larger hole devoured you...';
  const nb = $('deathNewBest');
  if (nb) { if (isNewBest) nb.innerHTML = `<div class="new-best-badge">🏆 NEW BEST: ${_bestScore}</div>`; else nb.innerHTML = _bestScore > 0 ? `<div style="font-size:11px;opacity:.45;margin-bottom:4px;color:var(--cg)">Best: ${_bestScore}</div>` : ''; }
  const hud = $('hud'); if (hud) hud.style.display = 'none';
  const scDeath = $('scDeath'); if (scDeath) scDeath.style.display = 'flex';
}

function showEnd(title) {
  if (!gameRunning) return; gameRunning = false; clearInterval(timerInterval); stopBGMusic();
  const isNewBest = playerScore > _bestScore; if (isNewBest) { _bestScore = playerScore; setBestScore(_bestScore); }
  const all = [{ name: 'Player', score: playerScore, me: true, css: player?.css }, ...enemies.map(e => ({ name: e.name, score: e.score, css: e.css }))].sort((a, b) => b.score - a.score);
  const rank = all.findIndex(e => e.me) + 1;
  const endTitle = $('endTitle'); if (endTitle) endTitle.textContent = title || 'TIME UP!';
  const eScore = $('eScore'); if (eScore) eScore.textContent = String(playerScore);
  const eRank = $('eRank'); if (eRank) eRank.textContent = '#' + rank;
  const eLevel = $('eLevel'); if (eLevel) eLevel.textContent = String(player.level);
  const eEaten = $('eEaten'); if (eEaten) eEaten.textContent = String(player.objectsEaten);
  const nb = $('endNewBest');
  if (nb) { if (isNewBest) nb.innerHTML = `<div class="new-best-badge">🏆 NEW BEST!</div>`; else nb.innerHTML = _bestScore > 0 ? `<div style="font-size:11px;opacity:.45;margin-bottom:4px;color:var(--cg)">Best: ${_bestScore}</div>` : ''; }
  const endLb = $('endLb');
  if (endLb) { endLb.innerHTML = all.map((en, i) => { const md = ['🥇', '🥈', '🥉'][i] || '#' + (i + 1); return `<div class="end-row ${en.me ? 'me' : 'ai'}">${md} ${en.name.substring(0, 12)}<span>${en.score}pts</span></div>`; }).join(''); }
  const hud = $('hud'); if (hud) hud.style.display = 'none';
  const scEnd = $('scEnd'); if (scEnd) scEnd.style.display = 'flex';
}

// ── Shop ─────────────────────────────────────────────────
export function renderShop() {
  const shopCoins = $('shopCoins'); if (shopCoins) shopCoins.textContent = String(SAVE.coins);
  const shopGrid = $('shopGrid');
  if (!shopGrid) return;
  shopGrid.innerHTML = SKINS.map(sk => {
    sk.owned = SAVE.owned.includes(sk.id);
    const eq = SAVE.skin === sk.id;
    return `<div class="skin-card ${sk.owned ? 'owned' : ''} ${eq ? 'eq' : ''}" data-id="${sk.id}"><div class="skin-preview" style="background:radial-gradient(circle at 35% 35%,rgba(255,255,255,.3),${sk.css});box-shadow:0 0 14px ${sk.css}"></div><div class="skin-name">${sk.name}</div><div class="skin-cost">${sk.owned ? (eq ? '✓ Equipped' : 'Equip') : '🪙 ' + sk.price}</div></div>`;
  }).join('');
  shopGrid.querySelectorAll('.skin-card').forEach(c => {
    c.addEventListener('click', () => {
      const sk = SKINS.find(s => s.id === (c as HTMLElement).dataset.id);
      if (!sk) return;
      if (sk.owned) { SAVE.skin = sk.id; persistSave(SAVE); renderShop(); showToast('Skin: ' + sk.name); }
      else if (SAVE.coins >= sk.price) { SAVE.coins -= sk.price; SAVE.owned.push(sk.id); sk.owned = true; SAVE.skin = sk.id; persistSave(SAVE); renderShop(); showToast('✅ ' + sk.name + ' unlocked!'); }
      else showToast('❌ Need 🪙 ' + sk.price);
    });
  });
}

// ── Wave System ──────────────────────────────────────────
let _waveAlertTimeout = null;
function tickWaveSystem() {
  if (gameMode !== 'freeplay' || !gameRunning) return;
  _waveTimer++;
  if (_waveTimer < WAVE_INTERVAL * 60) return;
  _waveTimer = 0; _waveNumber++;
  const liveEnemies = enemies.filter(e => e.alive).length;
  if (liveEnemies >= MAX_ENEMIES_ENDLESS) return;
  const a = Math.random() * Math.PI * 2;
  const spawnR = WORLD_SIZE - 8;
  const i = (_waveNumber - 1) % 8;
  const ne = mkHole(Math.cos(a) * spawnR, Math.sin(a) * spawnR, AI_HEX[i], AI_CSS[i], AI_NAMES[i], false);
  const spawnRadius = gameDifficulty === 'hard' ? 2.5 : gameDifficulty === 'easy' ? 1.2 : 1.5;
  ne.radius = spawnRadius + (_waveNumber - 1) * 0.3;
  enemies.push(ne);
  const wa = $('waveAlert');
  if (wa) { wa.textContent = '⚠ WAVE ' + (_waveNumber + 1); wa.style.opacity = '1'; if (_waveAlertTimeout) clearTimeout(_waveAlertTimeout); _waveAlertTimeout = setTimeout(() => { wa.style.opacity = '0'; }, 2000); }
  showToast('🌊 Wave ' + (_waveNumber + 1) + '! New enemy spawned!');
}

// ── Minimap ──────────────────────────────────────────────
let _mmFrame = 0;
function updateMinimap() {
  if (!player || !gameRunning) return;
  _mmFrame++;
  if (_mmFrame % 6 !== 0) return;
  const _mm = $('minimap') as HTMLCanvasElement;
  if (!_mm) return;
  const _mmS = 110, _mmR = _mmS / 2, _mmScale = _mmS / (WORLD_SIZE * 2);
  const cx = _mm.getContext('2d'), r = _mmR;
  cx.clearRect(0, 0, _mmS, _mmS);
  cx.save();
  cx.beginPath(); cx.arc(r, r, r, 0, Math.PI * 2); cx.clip();
  cx.fillStyle = 'rgba(20,28,48,0.9)'; cx.fillRect(0, 0, _mmS, _mmS);
  cx.strokeStyle = 'rgba(80,90,110,0.6)'; cx.lineWidth = 1;
  ROAD_CX.forEach(rx => { const sx = (rx + WORLD_SIZE) * _mmScale; cx.beginPath(); cx.moveTo(sx, 0); cx.lineTo(sx, _mmS); cx.stroke(); });
  ROAD_CZ.forEach(rz => { const sz = (rz + WORLD_SIZE) * _mmScale; cx.beginPath(); cx.moveTo(0, sz); cx.lineTo(_mmS, sz); cx.stroke(); });
  if (enemies) enemies.forEach(e => {
    if (!e.alive) return;
    const ex = (e.x + WORLD_SIZE) * _mmScale, ez = (e.z + WORLD_SIZE) * _mmScale;
    const dotR = Math.max(2, e.radius * _mmScale * 1.4);
    cx.beginPath(); cx.arc(ex, ez, dotR, 0, Math.PI * 2); cx.fillStyle = e.css; cx.fill();
    const lvl = getLvl(e.radius);
    cx.font = `bold ${Math.max(6, dotR * 1.1)}px monospace`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillStyle = e.radius > player.radius ? '#ff4444' : '#ffffff'; cx.fillText(String(lvl), ex, ez);
  });
  const px = (player.x + WORLD_SIZE) * _mmScale, pz = (player.z + WORLD_SIZE) * _mmScale;
  cx.beginPath(); cx.arc(px, pz, Math.max(3, player.radius * _mmScale * 1.6), 0, Math.PI * 2); cx.fillStyle = '#ffffff'; cx.fill();
  cx.restore();
  _mm.style.borderColor = player.frenzyActive ? 'rgba(0,255,136,.7)' : 'rgba(0,238,255,.28)';
}

// ── Enemy Arrow ──────────────────────────────────────────
function updateEnemyArrow() {
  const _arrowEl = $('enemyArrow');
  if (!_arrowEl) return;
  if (!player || !player.alive || !enemies || !gameRunning) { _arrowEl.style.display = 'none'; return; }
  let threat = null, tDist = Infinity;
  enemies.forEach(e => { if (!e.alive || e.radius <= player.radius * 0.9) return; const d = Math.hypot(e.x - player.x, e.z - player.z); if (d < tDist) { tDist = d; threat = e; } });
  if (!threat || tDist < 30) { _arrowEl.style.display = 'none'; return; }
  const angle = Math.atan2(threat.z - player.z, threat.x - player.x);
  const screenAngle = angle - Math.PI * 0.5;
  const edgePad = 52;
  const hw = innerWidth / 2, hh = innerHeight / 2;
  const ax = hw + Math.cos(screenAngle) * (hw - edgePad);
  const az = hh + Math.sin(screenAngle) * (hh - edgePad);
  _arrowEl.style.display = 'block'; _arrowEl.style.left = ax + 'px'; _arrowEl.style.top = az + 'px';
  const _arrowInner = _arrowEl.querySelector('div');
  if (_arrowInner) { _arrowInner.style.transform = `translate(-50%,-50%) rotate(${screenAngle}rad)`; const poly = _arrowInner.querySelector('polygon'); if (poly) poly.setAttribute('fill', threat.radius > player.radius * 1.5 ? '#ff2244' : '#ff8800'); }
}

// ── Respawn ──────────────────────────────────────────────
const RESPAWN_OBJ_TYPES = ['cone', 'cone', 'person', 'person', 'bin', 'mailbox', 'hydrant', 'bench'];
function respawnSmallObjects() {
  if (!player || !gameRunning) return;
  const n = 8 + Math.floor(Math.random() * 6);
  for (let i = 0; i < n; i++) {
    const rx = ROAD_CX[Math.floor(Math.random() * ROAD_CX.length)];
    const rz = ROAD_CZ[Math.floor(Math.random() * ROAD_CZ.length)];
    const ox = rx + (Math.random() > 0.5 ? ROAD_WIDTH * 0.6 : -ROAD_WIDTH * 0.6);
    const oz = rz + (Math.random() > 0.5 ? ROAD_WIDTH * 0.6 : -ROAD_WIDTH * 0.6);
    let tooClose = false;
    [player, ...enemies].forEach(h => { if (h.alive && Math.hypot(h.x - ox, h.z - oz) < h.radius * 2.5) tooClose = true; });
    if (tooClose) continue;
    const type = RESPAWN_OBJ_TYPES[i % RESPAWN_OBJ_TYPES.length];
    let sw;
    if (type === 'cone') sw = mkCone(ox, oz);
    else if (type === 'person') sw = mkPerson(ox, oz);
    else if (type === 'bin') sw = mkBin(ox, oz);
    else if (type === 'mailbox') sw = mkMailbox(ox, oz, Math.random() * Math.PI);
    else if (type === 'hydrant') sw = mkHydrant(ox, oz);
    else sw = mkBench(ox, oz, Math.random() * Math.PI);
    swallowables.push(sw);
    _allSWCache.push(sw);
  }
}

function checkBattleEnd() { if (gameMode !== 'battle' || !gameRunning) return; const alive = [player, ...enemies].filter(e => e.alive); if (alive.length === 1) { alive[0].isPlayer ? showEnd('VICTORY!') : onDeath(alive[0].name); } }

const _skyCol = new THREE.Color();
let _skyFrame = 0;
function updateSky() {
  if (!gameRunning) return;
  if (IS_MOBILE && (++_skyFrame % 3 !== 0)) return;
  let t;
  if (gameMode === 'time') t = 1 - (timeLeft / ROUND_TIME);
  else t = (Math.sin(Date.now() * 0.00006) + 1) * 0.5;
  _skyPalette.top.setHSL(0.58 - t * 0.12, 0.58 + t * 0.06, 0.72 - t * 0.24);
  _skyPalette.horizon.setHSL(0.10 - t * 0.03, 0.72, 0.78 - t * 0.16);
  _skyPalette.fog.copy(_skyPalette.top).lerp(_skyPalette.horizon, 0.42);
  _skyCol.copy(_skyPalette.top).lerp(_skyPalette.horizon, 0.35);
  renderer.setClearColor(_skyCol);
  scene.fog.color.copy(_skyPalette.fog);
  renderer.toneMappingExposure = 1.02 + (1 - t) * 0.18;
  if (_skyDome) _skyDome.material.color.copy(_skyPalette.top).lerp(_skyPalette.horizon, 0.28);
  if (_skyGlow) {
    _skyGlow.material.opacity = 0.32 + (1 - t) * 0.18;
    _skyGlow.lookAt(cam.position);
  }
  if (_sunSprite) {
    _sunSprite.material.opacity = 0.88 - t * 0.28;
    _sunSprite.position.y = 92 - t * 18;
    _sunSprite.lookAt(cam.position);
  }
  _clouds.forEach((cloud, i) => {
    cloud.position.x += cloud.userData.drift;
    if (cloud.position.x > 180) cloud.position.x = -180;
    cloud.position.y += Math.sin(Date.now() * 0.00025 + cloud.userData.bob + i) * 0.018;
    cloud.material.opacity = 0.10 + (1 - t) * 0.2;
    cloud.lookAt(cam.position);
  });
}

// ── Game Loop ────────────────────────────────────────────
function gameLoop() {
  _animFrame = requestAnimationFrame(gameLoop);
  if (gameRunning) {
    if (player && player.alive) { const { dx, dz } = getInput(); tickPhysics(player, dx, dz, CFG.P_SPD, CFG.P_DRAG); }
    enemies.forEach(tickAI);
    updateMovingCars();
    updateNPCs();
    tickParticles();
    tickAbsorbing();
    tickBuildingClip();
    updateHUD();
    updateMinimap();
    updateEnemyArrow();
    updateSky();
    tickWaveSystem();
    if (Date.now() - _lastRespawnTime > _respawnIntervalMs) { respawnSmallObjects(); _lastRespawnTime = Date.now(); }
    if (gameMode === 'battle') checkBattleEnd();
  }
  tickCam();
  renderer.render(scene, cam);
}
