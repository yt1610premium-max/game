/**
 * ══════════════════════════════════════════════════════════
 * BLACK HOLE CITY — Main Game Container
 * ══════════════════════════════════════════════════════════
 * 
 * Root React component that renders all game UI elements
 * and initializes the Three.js game engine on mount.
 * 
 * Structure:
 *   - Canvas (Three.js renders here)
 *   - HUD overlay (score, timer, abilities)
 *   - Screen overlays (start, shop, death, end)
 *   - Dialogs (quit confirmation)
 */

import { useEffect, useRef } from 'react';
import '../../game/styles.css';
import {
  initEngine, startGame as engineStart, goMenu,
  doBoost, doMagnet, doFrenzy,
  pauseForQuit, resumeGame, confirmQuit,
  renderShop, destroyEngine,
} from '../../game/engine';

const GameContainer = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (canvasRef.current && !initialized.current) {
      initialized.current = true;
      initEngine(canvasRef.current);

      // Wire up mode selection
      document.querySelectorAll('.mode-card').forEach(c =>
        c.addEventListener('click', () => {
          document.querySelectorAll('.mode-card').forEach(x => x.classList.remove('sel'));
          c.classList.add('sel');
        })
      );
      document.querySelectorAll('.difficulty-btn').forEach(c =>
        c.addEventListener('click', () => {
          document.querySelectorAll('.difficulty-btn').forEach(x => x.classList.remove('sel'));
          c.classList.add('sel');
        })
      );
    }
    return () => { destroyEngine(); };
  }, []);

  const handlePlay = () => {
    const modeEl = document.querySelector('.mode-card.sel') as HTMLElement;
    const difEl = document.querySelector('.difficulty-btn.sel') as HTMLElement;
    const mode = modeEl?.dataset.mode || 'time';
    const dif = difEl?.dataset.dif || 'normal';
    engineStart(mode, dif);
  };

  const handleShop = () => {
    const start = document.getElementById('scStart');
    const shop = document.getElementById('scShop');
    if (start) start.style.display = 'none';
    if (shop) shop.style.display = 'flex';
    renderShop();
  };

  const handleShopBack = () => {
    const start = document.getElementById('scStart');
    const shop = document.getElementById('scShop');
    if (shop) shop.style.display = 'none';
    if (start) start.style.display = 'flex';
  };

  return (
    <div style={{ background: '#000', overflow: 'hidden', width: '100vw', height: '100vh', fontFamily: "'Rajdhani', sans-serif", touchAction: 'none', userSelect: 'none' }}>
      {/* ── Three.js Canvas ─────────────────────────────── */}
      <canvas ref={canvasRef} id="cvs" className="game-canvas" />

      {/* ── Level Up Flash ──────────────────────────────── */}
      <div id="lvlFlash" className="level-flash">
        <div className="flash-text">LEVEL UP!</div>
      </div>

      {/* ── HUD Overlay ─────────────────────────────────── */}
      <div id="hud" className="hud">
        <div id="topBar" className="top-bar">
          <button id="btnMenuBack" className="menu-back-btn" onClick={pauseForQuit}>← MENU</button>
          <div className="pill" id="timerPill">
            <span style={{ fontSize: 13 }}>⏱</span>
            <span className="pill-value" id="timerV">01:30</span>
          </div>
          <div className="pill">
            <span style={{ fontSize: 11, opacity: 0.45, color: '#fff', letterSpacing: 1 }}>SCORE</span>
            <span id="scoreV" className="score-value">0</span>
          </div>
          <div className="pill">
            <span style={{ fontSize: 16 }}>🪙</span>
            <span id="coinV" className="coin-value">0</span>
          </div>
          <div className="pill mode-label-pill" id="modeLbl" style={{ fontSize: 11, fontWeight: 700, color: 'var(--cp)', letterSpacing: 1.5 }}>TIME</div>
        </div>

        {/* Level Badge */}
        <div id="lvlBadge" className="level-badge">
          <span className="xp-label">Level</span>
          <div id="lvlNum" className="level-number">1</div>
          <div id="xpW" className="xp-wrapper"><div id="xpB" className="xp-bar" style={{ width: '0%' }} /></div>
        </div>

        {/* Leaderboard */}
        <div id="lbPanel" className="leaderboard-panel">
          <div className="lb-title">🏆 Rankings</div>
          <div id="lbRows" />
        </div>

        {/* Abilities */}
        <div id="abilBar" className="ability-bar">
          <button className="ability-btn boost" id="btnBoost" onClick={doBoost}>
            <span className="ability-icon">⚡</span>
            <span className="ability-key">Q BOOST</span>
            <div className="cooldown-overlay" id="cdBoost" />
          </button>
          <button className="ability-btn magnet" id="btnMagnet" onClick={doMagnet}>
            <span className="ability-icon">🧲</span>
            <span className="ability-key">E MAGNET</span>
            <div className="cooldown-overlay" id="cdMagnet" />
          </button>
          <button className="ability-btn trail" id="btnTrail" onClick={doFrenzy}>
            <span className="ability-icon">💫</span>
            <span className="ability-key">R FRENZY</span>
            <div className="cooldown-overlay" id="cdTrail" />
          </button>
        </div>

        {/* Progress */}
        <div id="progStrip" className="progress-strip">
          <div id="progFill" className="progress-fill" style={{ width: '0%' }} />
        </div>
        <div id="gHint" className="ghost-hint">👻 Grow bigger to eat this!</div>
        <div id="waveAlert" className="wave-alert" />

        {/* Minimap */}
        <canvas id="minimap" width={110} height={110} style={{ position: 'absolute', bottom: 12, left: 14, borderRadius: '50%', border: '2px solid rgba(0,238,255,.28)', background: 'rgba(4,8,18,.78)', pointerEvents: 'none' }} />

        {/* Enemy Arrow */}
        <div id="enemyArrow" style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none', display: 'none' }}>
          <div style={{ width: 20, height: 20, position: 'absolute', transform: 'translate(-50%,-50%)' }}>
            <svg viewBox="0 0 20 20" width={20} height={20}><polygon points="10,0 20,20 10,14 0,20" fill="#ff3366" opacity={0.9} /></svg>
          </div>
        </div>
      </div>

      {/* ── Touch Hint ──────────────────────────────────── */}
      <div id="touchHint" className="touch-hint">DRAG ANYWHERE TO MOVE</div>

      {/* ── Quit Dialog ─────────────────────────────────── */}
      <div id="quitDialog" className="quit-dialog">
        <div className="quit-box">
          <h2>Quit Game?</h2>
          <p>Your current progress will be lost.</p>
          <div className="quit-buttons">
            <button className="game-btn btn-secondary" onClick={resumeGame} style={{ padding: '9px 20px', fontSize: 12 }}>KEEP PLAYING</button>
            <button className="game-btn btn-danger" onClick={confirmQuit} style={{ padding: '9px 20px', fontSize: 12 }}>QUIT</button>
          </div>
        </div>
      </div>

      {/* ── Toast ───────────────────────────────────────── */}
      <div id="toast" className="game-toast" />

      {/* ── Start Screen ────────────────────────────────── */}
      <div className="game-screen" id="scStart">
        <div style={{ fontSize: 82, marginBottom: -8, filter: 'drop-shadow(0 0 34px rgba(0,238,255,.45))' }}>⚫</div>
        <h1><span className="gradient-text">Hole Master</span></h1>
        <div className="subtitle">Swallow everything — people, cars, lamps, buildings! Grow huge and devour rival holes.</div>
        <div className="mode-grid">
          <div className="mode-card sel" data-mode="time"><span className="mode-icon">⏱</span><div className="mode-name">TIME</div><div className="mode-desc">90s sprint</div></div>
          <div className="mode-card" data-mode="freeplay"><span className="mode-icon">∞</span><div className="mode-name">FREEPLAY</div><div className="mode-desc">Absorb everything</div></div>
          <div className="mode-card" data-mode="battle"><span className="mode-icon">⚔️</span><div className="mode-name">BATTLE</div><div className="mode-desc">Last hole wins</div></div>
        </div>
        <div style={{ fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', opacity: 0.38, color: '#fff', marginTop: 6 }}>DIFFICULTY</div>
        <div className="difficulty-grid">
          <div className="difficulty-btn easy" data-dif="easy">EASY</div>
          <div className="difficulty-btn sel" data-dif="normal">NORMAL</div>
          <div className="difficulty-btn hard" data-dif="hard">HARD</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 9, width: '100%', marginTop: 10 }}>
          <button className="game-btn btn-primary" onClick={handlePlay}>▶ PLAY</button>
          <button className="game-btn btn-secondary" onClick={handleShop}>🔴🟠🟡🟢🔵🟣</button>
        </div>
      </div>

      {/* ── Death Callout ───────────────────────────────── */}
      <div id="deathCallout" className="death-callout">
        <div id="calloutName" className="callout-name">VOIDKING</div>
        <div id="calloutSub" className="callout-sub">DEVOURED YOU</div>
      </div>

      {/* ── Shop Screen ─────────────────────────────────── */}
      <div className="game-screen" id="scShop" style={{ display: 'none' }}>
        <h1 style={{ fontSize: 26, letterSpacing: 2 }}><span style={{ color: 'var(--cg)' }}>⚡</span> SHOP</h1>
        <div style={{ fontSize: 12, opacity: 0.38, marginBottom: 12 }}>Coins: <span id="shopCoins" style={{ color: 'var(--cg)', fontWeight: 700 }}>0</span></div>
        <div className="shop-grid" id="shopGrid" />
        <button className="game-btn btn-secondary" onClick={handleShopBack} style={{ marginTop: 12 }}>← BACK</button>
      </div>

      {/* ── Death Screen ────────────────────────────────── */}
      <div className="game-screen" id="scDeath" style={{ display: 'none' }}>
        <div className="death-icon">💀</div>
        <h1><span className="death-text">DEVOURED!</span></h1>
        <div className="subtitle" id="dMsg">A larger hole consumed you...</div>
        <div id="deathNewBest" />
        <div className="stats-grid">
          <div className="stat-card"><div className="stat-value" id="dScore">0</div><div className="stat-label">Score</div></div>
          <div className="stat-card"><div className="stat-value" id="dRank">#1</div><div className="stat-label">Rank</div></div>
          <div className="stat-card"><div className="stat-value" id="dLevel">1</div><div className="stat-label">Level</div></div>
          <div className="stat-card"><div className="stat-value" id="dEaten">0</div><div className="stat-label">Eaten</div></div>
        </div>
        <div className="btn-column">
          <button className="game-btn btn-danger" onClick={handlePlay}>🔄 TRY AGAIN</button>
          <button className="game-btn btn-secondary" onClick={goMenu}>← MENU</button>
        </div>
      </div>

      {/* ── End Screen ──────────────────────────────────── */}
      <div className="game-screen" id="scEnd" style={{ display: 'none' }}>
        <div style={{ fontSize: 58, marginBottom: -4 }}>🏆</div>
        <h1><span id="endTitle" className="gradient-text">TIME UP!</span></h1>
        <div id="endNewBest" />
        <div className="stats-grid" style={{ marginTop: 8 }}>
          <div className="stat-card"><div className="stat-value" id="eScore">0</div><div className="stat-label">Score</div></div>
          <div className="stat-card"><div className="stat-value" id="eRank">#1</div><div className="stat-label">Rank</div></div>
          <div className="stat-card"><div className="stat-value" id="eLevel">1</div><div className="stat-label">Level</div></div>
          <div className="stat-card"><div className="stat-value" id="eEaten">0</div><div className="stat-label">Eaten</div></div>
        </div>
        <div className="end-leaderboard" id="endLb" />
        <div className="btn-column">
          <button className="game-btn btn-primary" onClick={handlePlay}>🔄 PLAY AGAIN</button>
          <button className="game-btn btn-secondary" onClick={goMenu}>← MENU</button>
        </div>
      </div>
    </div>
  );
};

export default GameContainer;
