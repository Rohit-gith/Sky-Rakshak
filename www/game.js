/* Sky Rakshak — neon arcade shooter.
   Hook: touch = full speed + fire, lift finger = time slows down. */
'use strict';
(() => {

// ---------- Canvas & layout ----------
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const safeProbe = document.getElementById('safe');
let W = 400, H = 700, scale = 1, dpr = 1, bgGrad = null;
let safeTop = 0, safeL = 0, safeR = 0, safeB = 0; // notch / gesture-bar insets, in game units
let short = false;                                // little height (phones): menus switch to two columns
let turned = false;                               // canvas is drawn sideways on an upright phone
const TOUCH = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches) || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const MOUSE = !TOUCH;

// The game world takes the shape of the screen, so it fills every device:
//   narrow desktop windows: 400 wide, as tall as the window
//   tablets / desktop: 640 tall, as wide as the screen
//   phones sideways: less tall, so that text and buttons stay readable
function worldSize(cw, ch) {
  const a = cw / ch;
  if (a <= 400 / 640) return [400, Math.min(1100, Math.round(400 / a))];
  const h = a >= 1.3 ? Math.round(clamp(ch * 1.15, 420, 640)) : 640;
  return [Math.round(Math.min(h * a, h * 2.6)), h];
}
function resize() {
  // the part of the page that is really visible, without browser bars
  let vw = window.innerWidth, vh = window.innerHeight;
  const vv = window.visualViewport;
  if (vv && Math.abs(vv.scale - 1) < 0.01) { vw = Math.min(vw, vv.width); vh = Math.min(vh, vv.height); }
  if (!vw || !vh) return;
  // Always landscape on phones and tablets: if the screen is upright, turn the game instead
  turned = TOUCH && vh > vw;
  const cw = turned ? vh : vw, ch = turned ? vw : vh;
  const oldW = W, oldH = H;
  [W, H] = worldSize(cw, ch);
  scale = Math.min(cw / W, ch / H);
  // cap the pixel count so big high-density screens stay smooth
  dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(4e6 / (cw * ch))));
  cv.style.width = W * scale + 'px';
  cv.style.height = H * scale + 'px';
  const bw = Math.round(W * scale * dpr), bh = Math.round(H * scale * dpr);
  if (cv.width !== bw) cv.width = bw;
  if (cv.height !== bh) cv.height = bh;
  // insets are measured from the screen edge; the canvas may start a little further in
  const cs = getComputedStyle(safeProbe), mx = (cw - W * scale) / 2, my = (ch - H * scale) / 2;
  const inset = (v, m) => Math.max(0, (parseFloat(v) || 0) - m) / scale;
  // when turned, the game's left edge is the top of the phone
  cv.style.transform = turned ? `translate(${vw - my}px, ${mx}px) rotate(90deg)` : `translate(${mx}px, ${my}px)`;
  safeTop = inset(turned ? cs.paddingRight : cs.paddingTop, my);
  safeB = inset(turned ? cs.paddingLeft : cs.paddingBottom, my);
  safeL = inset(turned ? cs.paddingTop : cs.paddingLeft, mx);
  safeR = inset(turned ? cs.paddingBottom : cs.paddingRight, mx);
  short = W > H && H - safeTop - safeB < 610;
  bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#120530');
  bgGrad.addColorStop(0.6, '#070218');
  bgGrad.addColorStop(1, '#02010a');
  if (W !== oldW || H !== oldH) {
    // keep everything at the same relative place when the screen changes shape
    const kx = W / oldW, ky = H / oldH;
    for (const list of [bullets, ebullets, enemies, pickups, parts, texts, rings]) for (const o of list) { o.x *= kx; o.y *= ky; }
    for (const e of enemies) if (e.ty) e.ty *= ky;
    if (P) { P.x *= kx; P.y *= ky; }
    if ((oldW > oldH) !== (W > H)) pauseGame(); // rotated mid-fight
    initStars();
  }
  if (P) { clampPlayer(); P.lx = P.x; }
  lastPtr = null;
}
const clampPlayer = () => {
  P.x = clamp(P.x, 16 + safeL, W - 16 - safeR);
  P.y = clamp(P.y, safeTop + 80, H - 30 - safeB);
};
// Enemies enter through a centred lane, so wide screens are not spread too thin
const laneHalf = () => Math.min(W, 720) / 2;

// ---------- Helpers ----------
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const TAU = Math.PI * 2;
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function compact(a) {
  let j = 0;
  for (let i = 0; i < a.length; i++) if (!a[i].dead) a[j++] = a[i];
  a.length = j;
}

// ---------- Save data ----------
const KEY = 'skyrakshak_save_v1';
const save = { coins: 0, best: 0, up: { rate: 0, dmg: 0, hp: 0, mag: 0 }, skins: [0], skin: 0, lastDaily: '', muted: false, games: 0 };
try {
  const s = JSON.parse(localStorage.getItem(KEY));
  if (s) { Object.assign(save, s); save.up = Object.assign({ rate: 0, dmg: 0, hp: 0, mag: 0 }, s.up || {}); }
} catch (e) { /* fresh save */ }
function store() { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* storage full/blocked */ } }

const UPG = [
  { k: 'rate', name: 'FIRE RATE', desc: 'Shoot faster', max: 5, costs: [60, 150, 300, 550, 900] },
  { k: 'dmg', name: 'DAMAGE', desc: 'Bullets hit harder', max: 5, costs: [80, 180, 350, 600, 1000] },
  { k: 'hp', name: 'ARMOR', desc: '+1 life per level', max: 3, costs: [200, 500, 1000] },
  { k: 'mag', name: 'MAGNET', desc: 'Pull coins from far', max: 3, costs: [100, 250, 500] },
];
const SKINS = [
  { n: 'NEON', c: '#38e8ff', cost: 0 },
  { n: 'BLAZE', c: '#ff7a2f', cost: 400 },
  { n: 'VENOM', c: '#4dff88', cost: 700 },
  { n: 'ROYAL', c: '#c77dff', cost: 1100 },
  { n: 'GOLDEN', c: '#ffd23f', cost: 1800 },
];
const skinCol = () => SKINS[save.skin].c;
const fireInterval = () => 0.15 * (1 - 0.1 * save.up.rate);
const bulletDmg = () => 1 + 0.3 * save.up.dmg;
const magRange = () => 60 + 35 * save.up.mag;

// ---------- Audio (synthesised, no files needed) ----------
let AC = null, master, musicGain, musicFilter, noiseBuf;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  AC = new Ctx();
  master = AC.createGain();
  master.gain.value = save.muted ? 0 : 0.5;
  master.connect(AC.destination);
  musicFilter = AC.createBiquadFilter();
  musicFilter.type = 'lowpass';
  musicFilter.frequency.value = 6000;
  musicGain = AC.createGain();
  musicGain.gain.value = 0.16;
  musicGain.connect(musicFilter);
  musicFilter.connect(master);
  noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function tone(freq, dur, type = 'square', vol = 0.2, slideTo = 0, when = 0, dest = master) {
  if (!AC) return;
  const t = AC.currentTime + when;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + dur + 0.03);
}
function noise(dur, vol, freq) {
  if (!AC) return;
  const t = AC.currentTime;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf;
  f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(80, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur + 0.03);
}
const lastSfx = {};
function throttle(name, gap) {
  if (!AC) return false;
  const now = AC.currentTime;
  if (lastSfx[name] && now - lastSfx[name] < gap) return false;
  lastSfx[name] = now; return true;
}
const sfx = {
  shoot() { if (throttle('shoot', 0.07)) tone(900, 0.05, 'square', 0.035, 500); },
  hit() { if (throttle('hit', 0.04)) tone(320, 0.05, 'square', 0.05, 160); },
  boom(big) { if (throttle('boom', 0.05)) { noise(big ? 0.6 : 0.3, big ? 0.6 : 0.3, big ? 2000 : 1300); tone(big ? 90 : 140, big ? 0.6 : 0.25, 'sine', 0.35, 35); } },
  coin() { if (throttle('coin', 0.05)) tone(1300, 0.07, 'square', 0.05, 1900); },
  power() { [0, 0.07, 0.14].forEach((w, i) => tone(520 * (1 + i * 0.26), 0.12, 'triangle', 0.22, 0, w)); },
  hurt() { noise(0.45, 0.55, 900); tone(220, 0.45, 'sawtooth', 0.18, 50); },
  click() { tone(700, 0.06, 'triangle', 0.2, 1000); },
  wave() { [0, 0.1, 0.2, 0.3].forEach((w, i) => tone([523, 659, 784, 1046][i], 0.15, 'triangle', 0.18, 0, w)); },
  alarm() { for (let i = 0; i < 3; i++) tone(440, 0.3, 'sawtooth', 0.15, 220, i * 0.4); },
  bomb() { noise(1.0, 0.7, 3000); tone(60, 1.0, 'sine', 0.5, 30); },
};
function setMuted(m) {
  save.muted = m; store();
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.5, AC.currentTime, 0.02);
}

// Background music: simple synthwave loop, scheduled ahead of time
const STEP = 60 / 128 / 4;
const CHORDS = [[110, 130.81, 164.81], [87.31, 110, 130.81], [130.81, 164.81, 196], [98, 123.47, 146.83]];
let nextNote = 0, stepIdx = 0, musicOn = true;
function musicTick() {
  if (!AC || save.muted || !musicOn || AC.state !== 'running') return;
  if (nextNote < AC.currentTime) nextNote = AC.currentTime + 0.05;
  while (nextNote < AC.currentTime + 0.2) {
    const s = stepIdx % 16, ch = CHORDS[Math.floor(stepIdx / 16) % 4], when = nextNote - AC.currentTime;
    if (s % 4 === 0) tone(150, 0.18, 'sine', 0.9, 40, when, musicGain);
    if (s % 2 === 0) tone(ch[0] * (s % 4 === 2 ? 1 : 0.5), STEP * 1.8, 'sawtooth', 0.35, 0, when, musicGain);
    tone(ch[(s * 2) % 3] * (s % 8 < 4 ? 4 : 2), STEP * 0.9, 'triangle', 0.18, 0, when, musicGain);
    nextNote += STEP; stepIdx++;
  }
}

// Haptics: Capacitor plugin on the app, Vibration API in browsers
function buzz(ms) {
  try {
    const H = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
    if (H) H.vibrate({ duration: ms });
    else if (navigator.vibrate) navigator.vibrate(ms);
  } catch (e) { /* no haptics */ }
}

// ---------- Game state ----------
let state = 'menu'; // menu | shop | play | paused | dying | over
let P = null;
let bullets = [], ebullets = [], enemies = [], pickups = [], parts = [], texts = [], rings = [];
let stars = [];
let started = false, score = 0, wave = 0, spawnLeft = 0, spawnTimer = 0, waveDelay = 0, bossIncoming = 0;
let combo = 0, mult = 1, comboTimer = 0, runCoins = 0, kills = 0, shake = 0, timeScale = 1, boss = null;
let banner = null, dieT = 0, overT = 0, isNewBest = false, flash = 0, T = 0;
let touching = false, pid = null, lastPtr = null;
const keys = {};
let buttons = [];

function initStars() {
  stars = [];
  const n = Math.round(clamp(W * H / 3300, 90, 240));
  for (let i = 0; i < n; i++) {
    const layer = i % 3;
    stars.push({ x: Math.random() * W, y: Math.random() * H, s: [40, 90, 180][layer], r: [0.7, 1.2, 1.8][layer], a: [0.35, 0.6, 0.9][layer] });
  }
}

function newGame() {
  state = 'play'; started = false;
  score = 0; wave = 0; spawnLeft = 0; spawnTimer = 0; waveDelay = 0; bossIncoming = 0;
  combo = 0; mult = 1; comboTimer = 0; runCoins = 0; kills = 0; shake = 0; timeScale = 0.25; boss = null; flash = 0;
  bullets = []; ebullets = []; enemies = []; pickups = []; parts = []; texts = []; rings = []; banner = null;
  const mh = 3 + save.up.hp;
  P = { x: W / 2, y: H - (short ? 90 : 130) - safeB, lx: W / 2, r: 13, hp: mh, maxHp: mh, inv: 0, fireCd: 0, wlvl: 1, shield: 0, magnet: 0, tilt: 0, dead: false };
  touching = false; pid = null;
}

function showBanner(t, sub, col = '#ffffff') { banner = { t, sub, col, life: 2.2 }; }
function floatText(x, y, t, col = '#fff', size = 16) { texts.push({ x, y, t, col, size, life: 0.9 }); }
function burst(x, y, col, n, spd = 200, size = 3, life = 0.6) {
  for (let i = 0; i < n && parts.length < 700; i++) {
    const a = Math.random() * TAU, s = Math.random() * spd;
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * rand(0.5, 1), max: life, col, size: size * rand(0.6, 1.3) });
  }
}
function ring(x, y, maxR, col, life = 0.5) { rings.push({ x, y, maxR, col, life, max: life }); }

// ---------- Waves ----------
function startWave(n) {
  wave = n;
  if (n % 5 === 0) {
    bossIncoming = 3; spawnLeft = 0;
    showBanner('WARNING', 'BOSS INCOMING', '#ff2e63');
    sfx.alarm(); buzz(300);
  } else {
    spawnLeft = 6 + n * 2; spawnTimer = 1;
    showBanner('WAVE ' + n, n === 1 ? 'Defend the sky!' : 'Get ready', '#38e8ff');
    if (n > 1) sfx.wave();
  }
}
function pickType() {
  const n = wave;
  const pool = [['drone', 10], ['zig', n >= 2 ? 6 : 0], ['gunner', n >= 2 ? 4 : 0], ['dasher', n >= 3 ? 5 : 0], ['splitter', n >= 4 ? 3 : 0], ['tank', n >= 6 ? 2 : 0]];
  let total = 0; for (const p of pool) total += p[1];
  let r = Math.random() * total;
  for (const p of pool) { r -= p[1]; if (r < 0) return p[0]; }
  return 'drone';
}
function spawnGroup() {
  const t = pickType();
  if (t === 'drone' && spawnLeft >= 4 && Math.random() < 0.4) {
    const n = Math.min(5, spawnLeft);
    for (let i = 0; i < n; i++) {
      const o = i - (n - 1) / 2;
      spawnEnemy('drone', W / 2 + o * 58, -30 - Math.abs(o) * 28);
    }
    spawnLeft -= n;
  } else if (t === 'zig' && spawnLeft >= 2 && Math.random() < 0.5) {
    spawnEnemy('zig', W / 2 - laneHalf() + 40, -30).vx = 130;
    spawnEnemy('zig', W / 2 + laneHalf() - 40, -30).vx = -130;
    spawnLeft -= 2;
  } else {
    spawnEnemy(t); spawnLeft--;
  }
  spawnTimer = Math.max(0.35, 1.05 - wave * 0.045) * rand(0.7, 1.3);
}
function updateWaves(g) {
  if (waveDelay > 0) { waveDelay -= g; if (waveDelay <= 0) startWave(wave + 1); return; }
  if (bossIncoming > 0) { bossIncoming -= g; if (bossIncoming <= 0) spawnBoss(); return; }
  if (spawnLeft > 0) {
    spawnTimer -= g;
    if (spawnTimer <= 0) spawnGroup();
  } else if (enemies.length === 0) {
    const bonus = wave * 100;
    score += bonus;
    showBanner('WAVE CLEAR!', '+' + bonus + ' bonus', '#4dff88');
    waveDelay = 2.2;
  }
}

// ---------- Enemies ----------
const EDEF = {
  drone: { r: 13, hp: 1, col: '#ff4d6d', score: 10, coins: 1 },
  zig: { r: 12, hp: 1, col: '#ffb703', score: 15, coins: 1 },
  gunner: { r: 16, hp: 3, col: '#9d4edd', score: 30, coins: 3 },
  dasher: { r: 12, hp: 2, col: '#06d6a0', score: 25, coins: 2 },
  splitter: { r: 18, hp: 5, col: '#4cc9f0', score: 40, coins: 3 },
  tank: { r: 24, hp: 14, col: '#f72585', score: 80, coins: 6 },
};
function spawnEnemy(type, x, y) {
  const d = EDEF[type];
  const hp = Math.ceil(d.hp * (1 + (wave - 1) * 0.15));
  const e = {
    type, x: x != null ? x : W / 2 + rand(30 - laneHalf(), laneHalf() - 30), y: y != null ? y : -30, t: 0, r: d.r, hp, maxHp: hp,
    col: d.col, score: d.score, coins: d.coins, vx: 0, vy: 0, flash: 0, seed: Math.random() * TAU,
    fireCd: rand(1, 2.2), phase: 0, ang: Math.PI / 2, ty: rand(safeTop + 110, Math.max(safeTop + 140, H * 0.38)),
  };
  if (type === 'drone') { e.vy = 85 + wave * 4; e.amp = rand(20, 50); }
  if (type === 'zig') { e.vy = 100 + wave * 3; e.vx = Math.random() < 0.5 ? -130 : 130; }
  if (type === 'splitter') e.vy = 55;
  if (type === 'tank') e.vy = 32;
  enemies.push(e);
  return e;
}
function spawnBoss() {
  const lvl = wave / 5;
  const hp = Math.round(110 * lvl + 40 * lvl * lvl);
  const e = {
    type: 'boss', x: W / 2, y: -80, t: 0, r: 46, hp, maxHp: hp, col: '#ff2e63', score: 1000 * lvl, coins: 40 + 10 * lvl,
    flash: 0, seed: 0, fc: 1, pt: 0, spin: 0, summoned: -1, lvl,
  };
  enemies.push(e); boss = e;
}
function eshot(x, y, ang, spd, col = '#ffd23f', r = 5) {
  if (ebullets.length > 400) return;
  ebullets.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, r, col });
}
const aimAt = (e) => Math.atan2(P.y - e.y, P.x - e.x);

function updateEnemy(e, g) {
  e.t += g; e.flash -= g;
  const bspd = 150 + wave * 5;
  switch (e.type) {
    case 'drone':
      e.y += e.vy * g;
      e.x += (Math.cos(e.t * 2.2 + e.seed) * e.amp + e.vx) * g;
      break;
    case 'zig':
      e.y += e.vy * g; e.x += e.vx * g;
      { const l = W / 2 - laneHalf() + e.r, r = W / 2 + laneHalf() - e.r; if (e.x < l || e.x > r) { e.vx *= -1; e.x = clamp(e.x, l, r); } }
      break;
    case 'gunner':
      if (e.t < 9) e.y += (e.ty - e.y) * Math.min(1, 2 * g);
      else e.y += 110 * g;
      e.x = clamp(e.x + Math.sin(e.t + e.seed) * 45 * g, e.r, W - e.r);
      e.fireCd -= g;
      if (e.fireCd <= 0 && e.y > 0 && e.t < 9 && !P.dead) { eshot(e.x, e.y + 10, aimAt(e), bspd, '#e0aaff'); e.fireCd = rand(1.4, 2.2); }
      break;
    case 'dasher':
      if (e.phase === 0) {
        e.y += (e.ty - e.y) * Math.min(1, 2.5 * g);
        e.ang = aimAt(e);
        if (e.t > 1.3) { e.phase = 1; e.t = 0; }
      } else if (e.phase === 1) {
        e.ang = aimAt(e);
        if (e.t > 0.7) { e.phase = 2; const s = 430 + wave * 8; e.vx = Math.cos(e.ang) * s; e.vy = Math.sin(e.ang) * s; }
      } else {
        e.x += e.vx * g; e.y += e.vy * g;
        if (Math.random() < 0.6) parts.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.25, max: 0.25, col: e.col, size: 3 });
      }
      break;
    case 'splitter':
      e.y += e.vy * g;
      e.x = clamp(e.x + Math.sin(e.t * 1.5 + e.seed) * 55 * g, e.r, W - e.r);
      break;
    case 'tank':
      e.y += e.vy * g;
      e.fireCd -= g;
      if (e.fireCd <= 0 && e.y > 20 && !P.dead) {
        const a = aimAt(e);
        for (let i = -1; i <= 1; i++) eshot(e.x, e.y + 20, a + i * 0.25, bspd * 0.9, '#ff8fab', 6);
        e.fireCd = rand(1.8, 2.6);
      }
      break;
    case 'boss':
      updateBoss(e, g);
      break;
  }
  if (e.type !== 'boss' && (e.y > H + 60 || e.y < -200 || e.x < -80 || e.x > W + 80)) e.dead = true;
}

function updateBoss(e, g) {
  const top = safeTop + (short ? 145 : 150);
  if (e.y < top && e.pt === 0) { e.y += 70 * g; return; }
  e.pt += g;
  e.x = W / 2 + Math.sin(e.pt * 0.55) * (laneHalf() - 70);
  e.y = top + Math.sin(e.pt * 1.1) * 18;
  if (P.dead) return;
  const rage = e.hp < e.maxHp * 0.4 ? 0.7 : 1;
  const pat = Math.floor(e.pt / 4.5) % 4;
  const spd = 140 + e.lvl * 12;
  e.fc -= g;
  if (e.fc > 0) return;
  if (pat === 0) {           // spiral
    e.spin += 0.33;
    for (let k = 0; k < 3; k++) eshot(e.x, e.y, e.spin + k * TAU / 3, spd, '#ff5d8f');
    e.fc = 0.11 * rage;
  } else if (pat === 1) {    // aimed fan
    const a = aimAt(e);
    for (let i = -2; i <= 2; i++) eshot(e.x, e.y + 30, a + i * 0.16, spd + 50, '#ffd23f', 6);
    e.fc = 0.65 * rage;
  } else if (pat === 2) {    // ring
    const n = 16, off = Math.random() * TAU;
    for (let i = 0; i < n; i++) eshot(e.x, e.y, off + i * TAU / n, spd * 0.9, '#c77dff');
    e.fc = 1.1 * rage;
  } else {                   // summon + slow aimed shots
    const cycle = Math.floor(e.pt / 4.5);
    if (e.summoned !== cycle && enemies.length < 10) {
      e.summoned = cycle;
      for (const s of [-1, 1]) { const m = spawnEnemy('drone', e.x + s * 50, e.y + 20); m.vx = s * 40; }
    }
    eshot(e.x, e.y + 30, aimAt(e), spd + 30, '#ff8fab', 7);
    e.fc = 0.8 * rage;
  }
}

function damageEnemy(e, dmg, bx, by) {
  if (e.dead) return;
  e.hp -= dmg; e.flash = 0.06;
  burst(bx, by, e.col, 2, 120, 2, 0.25);
  sfx.hit();
  if (e.hp <= 0) killEnemy(e);
}

function killEnemy(e) {
  e.dead = true; kills++;
  combo++; comboTimer = 2.2;
  const newMult = Math.min(10, 1 + Math.floor(combo / 5));
  if (newMult > mult) floatText(P.x, P.y - 40, 'COMBO x' + newMult, '#ffd23f', 20);
  mult = newMult;
  const pts = e.score * mult;
  score += pts;
  floatText(e.x, e.y, '+' + pts, '#ffffff', e.type === 'boss' ? 28 : 14);
  const big = e.type === 'boss';
  burst(e.x, e.y, e.col, big ? 120 : Math.round(e.r * 1.6), big ? 420 : 240, big ? 5 : 3, big ? 1.2 : 0.6);
  burst(e.x, e.y, '#ffffff', big ? 40 : 6, big ? 300 : 150, 2, 0.4);
  ring(e.x, e.y, big ? 260 : e.r * 3.5, e.col, big ? 0.9 : 0.4);
  shake = Math.max(shake, big ? 28 : e.r > 20 ? 8 : 3);
  sfx.boom(big || e.r > 20);
  // drops
  for (let i = 0; i < e.coins; i++) dropPickup(e.x + rand(-10, 10), e.y + rand(-10, 10), 'coin');
  const chance = big ? 1 : (e.type === 'gunner' || e.type === 'tank' || e.type === 'splitter') ? 0.14 : 0.06;
  if (Math.random() < chance) dropPickup(e.x, e.y, randomPower());
  if (big) { dropPickup(e.x - 30, e.y, 'P'); dropPickup(e.x + 30, e.y, P.hp < P.maxHp ? 'H' : 'S'); }
  if (e.type === 'splitter') {
    for (const s of [-1, 1]) {
      const m = spawnEnemy('drone', e.x + s * 12, e.y);
      m.r = 9; m.hp = m.maxHp = 1; m.vx = s * 90; m.score = 5; m.coins = 0; m.col = '#90e0ef';
    }
  }
  if (big) {
    boss = null; flash = 1; buzz(400);
    // every enemy bullet on screen turns into a coin
    let n = 0;
    for (const b of ebullets) { if (n++ < 50) dropPickup(b.x, b.y, 'coin'); b.dead = true; }
    showBanner('BOSS DEFEATED!', '+' + pts, '#ffd23f');
  }
}

// ---------- Pickups ----------
const PCOL = { P: '#38e8ff', S: '#4dff88', M: '#ffd23f', B: '#ff2e63', H: '#ff4d6d' };
function randomPower() {
  const pool = [['P', 45], ['S', 20], ['M', 15], ['B', 12], ['H', P.hp < P.maxHp ? 10 : 0]];
  let total = 0; for (const p of pool) total += p[1];
  let r = Math.random() * total;
  for (const p of pool) { r -= p[1]; if (r < 0) return p[0]; }
  return 'P';
}
function dropPickup(x, y, type) {
  if (pickups.length > 200) return;
  pickups.push({ x, y, type, vx: rand(-90, 90), vy: rand(-170, -60), t: Math.random() * 6 });
}
function collect(p) {
  p.dead = true;
  if (p.type === 'coin') { runCoins++; sfx.coin(); return; }
  sfx.power(); buzz(30);
  ring(P.x, P.y, 60, PCOL[p.type], 0.4);
  switch (p.type) {
    case 'P':
      if (P.wlvl < 5) { P.wlvl++; floatText(P.x, P.y - 30, 'POWER UP!', PCOL.P, 18); }
      else { score += 500; floatText(P.x, P.y - 30, 'MAX POWER +500', PCOL.P, 18); }
      break;
    case 'S': P.shield = 7; floatText(P.x, P.y - 30, 'SHIELD!', PCOL.S, 18); break;
    case 'M': P.magnet = 9; floatText(P.x, P.y - 30, 'MAGNET!', PCOL.M, 18); break;
    case 'H': P.hp = Math.min(P.maxHp, P.hp + 1); floatText(P.x, P.y - 30, '+1 LIFE', PCOL.H, 18); break;
    case 'B': bomb(); break;
  }
}
function bomb() {
  sfx.bomb(); buzz(200); flash = 0.8; shake = 22;
  floatText(P.x, P.y - 30, 'MEGA BOMB!', PCOL.B, 22);
  ring(P.x, P.y, 600, '#ff2e63', 0.8);
  for (const b of ebullets) { b.dead = true; burst(b.x, b.y, b.col, 2, 80, 2, 0.3); }
  for (const e of enemies) damageEnemy(e, e.type === 'boss' ? 25 : 12, e.x, e.y);
}

// ---------- Player ----------
function fire() {
  const d = bulletDmg(), s = 640, l = P.wlvl, col = skinCol();
  const add = (ox, ang) => bullets.push({ x: P.x + ox, y: P.y - 14, vx: Math.sin(ang) * s, vy: -Math.cos(ang) * s, d, col });
  if (l === 1) add(0, 0);
  else if (l === 2) { add(-6, 0); add(6, 0); }
  else if (l === 3) { add(0, 0); add(-6, -0.13); add(6, 0.13); }
  else if (l === 4) { add(-5, 0); add(5, 0); add(-8, -0.18); add(8, 0.18); }
  else { add(0, 0); add(-5, -0.08); add(5, 0.08); add(-9, -0.22); add(9, 0.22); }
  sfx.shoot();
}
function hurt() {
  if (P.inv > 0 || P.dead) return;
  if (P.shield > 0) return;
  P.hp--; P.inv = 1.8;
  P.wlvl = Math.max(1, P.wlvl - 1);
  combo = 0; mult = 1; comboTimer = 0;
  shake = 16; flash = 0.5; buzz(150); sfx.hurt();
  burst(P.x, P.y, skinCol(), 30, 260, 3, 0.6);
  for (const b of ebullets) if (Math.hypot(b.x - P.x, b.y - P.y) < 90) b.dead = true;
  if (P.hp <= 0) gameOver();
}
function gameOver() {
  P.dead = true; state = 'dying'; dieT = 1.8; touching = false;
  burst(P.x, P.y, skinCol(), 120, 380, 4, 1.2);
  burst(P.x, P.y, '#ffffff', 40, 250, 2, 0.8);
  ring(P.x, P.y, 300, skinCol(), 1);
  sfx.boom(true); buzz(500); shake = 30;
  save.coins += runCoins;
  isNewBest = score > save.best;
  if (isNewBest) save.best = score;
  save.games++;
  store();
}

// ---------- Update ----------
function update(dt) {
  T += dt;
  musicTick();
  if (state === 'play' || state === 'dying') updateGame(dt);
  else {
    const g = dt * 0.6;
    for (const s of stars) { s.y += s.s * g; if (s.y > H) { s.y = 0; s.x = Math.random() * W; } }
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; if (p.life <= 0) p.dead = true; }
    compact(parts);
    if (state === 'over') overT += dt;
  }
  if (banner) { banner.life -= dt; if (banner.life <= 0) banner = null; }
  shake = Math.max(0, shake - dt * 40);
  flash = Math.max(0, flash - dt * 2.5);
}

function updateGame(dt) {
  const kx = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
  const ky = (keys.ArrowDown || keys.KeyS ? 1 : 0) - (keys.ArrowUp || keys.KeyW ? 1 : 0);
  const keyActive = kx !== 0 || ky !== 0 || keys.Space;
  if (keyActive && state === 'play' && !started) { started = true; startWave(1); }
  const active = (touching || keyActive) && started;
  const target = state === 'dying' ? 0.3 : active ? 1 : 0.2;
  timeScale += (target - timeScale) * Math.min(1, dt * (target > timeScale ? 12 : 7));
  const g = dt * timeScale;
  if (AC && musicFilter) musicFilter.frequency.setTargetAtTime(timeScale < 0.6 ? 450 : 6000, AC.currentTime, 0.08);

  for (const s of stars) { s.y += s.s * g * 1.6; if (s.y > H) { s.y = 0; s.x = Math.random() * W; } }

  if (state === 'play') {
    if (kx || ky) { P.x += kx * 340 * dt; P.y += ky * 340 * dt; }
    clampPlayer();
    const vx = (P.x - P.lx) / Math.max(dt, 0.001); P.lx = P.x;
    P.tilt += (clamp(vx / 600, -1, 1) - P.tilt) * Math.min(1, dt * 10);
    P.inv -= g; P.shield -= g; P.magnet -= g;
    if (active) {
      P.fireCd -= g;
      if (P.fireCd <= 0) { fire(); P.fireCd = Math.max(0, P.fireCd + fireInterval()); }
    }
    if (Math.random() < timeScale) parts.push({ x: P.x + rand(-3, 3), y: P.y + 15, vx: rand(-20, 20), vy: rand(90, 170), life: 0.3, max: 0.3, col: skinCol(), size: 2.5 });
    if (started) updateWaves(g);
    if (comboTimer > 0) { comboTimer -= g; if (comboTimer <= 0) { combo = 0; mult = 1; } }
  } else {
    dieT -= dt;
    if (dieT <= 0) { state = 'over'; overT = 0; }
  }

  // player bullets
  for (const b of bullets) {
    b.x += b.vx * g; b.y += b.vy * g;
    if (b.y < -20 || b.x < -20 || b.x > W + 20) b.dead = true;
  }
  // enemies (index loop: spawns during the loop are fine)
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead) continue;
    updateEnemy(e, g);
    if (e.dead) continue;
    for (const b of bullets) {
      if (b.dead) continue;
      const dx = b.x - e.x, dy = b.y - e.y;
      if (dx * dx + dy * dy < (e.r + 4) * (e.r + 4)) { b.dead = true; damageEnemy(e, b.d, b.x, b.y); if (e.dead) break; }
    }
    if (!e.dead && !P.dead && Math.hypot(e.x - P.x, e.y - P.y) < e.r * 0.8 + P.r * 0.7) {
      if (P.shield > 0) { if (e.type !== 'boss') damageEnemy(e, 99, e.x, e.y); }
      else if (P.inv <= 0) { hurt(); if (e.type !== 'boss') damageEnemy(e, 5, e.x, e.y); }
    }
  }
  // enemy bullets
  for (const b of ebullets) {
    if (b.dead) continue;
    b.x += b.vx * g; b.y += b.vy * g;
    if (b.y > H + 20 || b.y < -40 || b.x < -20 || b.x > W + 20) { b.dead = true; continue; }
    if (P.dead) continue;
    const d = Math.hypot(b.x - P.x, b.y - P.y);
    if (P.shield > 0 && d < 30) { b.dead = true; burst(b.x, b.y, '#4dff88', 4, 100, 2, 0.3); }
    else if (d < b.r + 5 && P.inv <= 0) { b.dead = true; hurt(); }
  }
  // pickups
  for (const p of pickups) {
    p.t += g;
    p.vy += (80 - p.vy) * Math.min(1, 2 * g);
    p.vx *= Math.pow(0.1, g);
    p.x += p.vx * g; p.y += p.vy * g;
    if (!P.dead) {
      const dx = P.x - p.x, dy = P.y - p.y, d = Math.hypot(dx, dy) || 1;
      const range = p.type === 'coin' ? (P.magnet > 0 ? 9999 : magRange()) : 55;
      if (d < range) { const k = (p.type === 'coin' && P.magnet > 0 ? 700 : 450) * g; p.x += dx / d * Math.min(d, k); p.y += dy / d * Math.min(d, k); }
      if (d < P.r + 12) collect(p);
    }
    if (p.y > H + 20) p.dead = true;
    p.x = clamp(p.x, 8, W - 8);
  }
  for (const p of parts) { p.x += p.vx * g; p.y += p.vy * g; p.vx *= Math.pow(0.15, g); p.vy *= Math.pow(0.15, g); p.life -= g; if (p.life <= 0) p.dead = true; }
  for (const t of texts) { t.y -= 40 * g; t.life -= g; if (t.life <= 0) t.dead = true; }
  for (const r of rings) { r.life -= g; if (r.life <= 0) r.dead = true; }
  compact(bullets); compact(enemies); compact(ebullets); compact(pickups); compact(parts); compact(texts); compact(rings);
}

// ---------- Drawing ----------
const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
function txt(t, x, y, size, col = '#fff', align = 'center', weight = '800') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = col; ctx.fillText(t, x, y);
}
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function poly(x, y, n, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const a = rot + i * TAU / n; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.closePath();
}
// Menus are laid out in a box that is centred in the visible area and shrunk if it
// would not fit, so nothing can end up under a notch, a browser bar or off the screen.
let view = { x: 0, y: 0, k: 1 };
const areaW = () => W - safeL - safeR - 24, areaH = () => H - safeTop - safeB - 12;
function fit(w, h, draw) {
  const k = Math.min(1, areaW() / w, areaH() / h);
  view = { k, x: safeL + (W - safeL - safeR - w * k) / 2, y: safeTop + (H - safeTop - safeB - h * k) / 2 };
  ctx.save(); ctx.translate(view.x, view.y); ctx.scale(k, k);
  draw();
  ctx.restore();
  view = { x: 0, y: 0, k: 1 };
}
function addBtn(b) {
  const v = view;
  buttons.push({ x: v.x + b.x * v.k, y: v.y + b.y * v.k, w: b.w * v.k, h: b.h * v.k, cb: b.cb });
}
// sparkles from inside a menu box, converted to screen position
function menuBurst(x, y, col, n, spd) {
  const v = view;
  return () => burst(v.x + x * v.k, v.y + y * v.k, col, n, spd, 3, 0.7);
}
function button(x, y, w, h, label, cb, col = '#38e8ff', size = 20, disabled = false) {
  const pad = Math.max(0, (60 - h) / 2 - 1); // small buttons get a finger-sized tap area
  addBtn({ x, y: y - pad, w, h: h + pad * 2, cb: disabled ? null : cb });
  ctx.save();
  rr(x, y, w, h, Math.min(14, h / 2));
  ctx.fillStyle = disabled ? 'rgba(255,255,255,0.05)' : hexA(col, 0.16); ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = disabled ? 'rgba(255,255,255,0.18)' : col;
  ctx.shadowColor = col; ctx.shadowBlur = disabled ? 0 : 14; ctx.stroke(); ctx.shadowBlur = 0;
  txt(label, x + w / 2, y + h / 2 + 1, size, disabled ? 'rgba(255,255,255,0.35)' : '#fff');
  ctx.restore();
}
function coinIcon(x, y, r) {
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = '#c99700'; ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, TAU); ctx.fill();
}
function heart(x, y, s, filled) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.6, y - s * 0.2, x - s * 0.6, y - s * 1.3, x, y - s * 0.4);
  ctx.bezierCurveTo(x + s * 0.6, y - s * 1.3, x + s * 1.6, y - s * 0.2, x, y + s * 0.9);
  ctx.closePath();
  if (filled) { ctx.fillStyle = '#ff4d6d'; ctx.fill(); }
  else { ctx.strokeStyle = 'rgba(255,77,109,0.5)'; ctx.lineWidth = 1.5; ctx.stroke(); }
}

function drawShip(x, y, col, s = 1, tilt = 0) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s); ctx.rotate(tilt * 0.18);
  ctx.globalCompositeOperation = 'lighter';
  const fl = 9 + Math.random() * 7;
  ctx.fillStyle = 'rgba(255,160,60,0.85)';
  ctx.beginPath(); ctx.moveTo(-5, 10); ctx.lineTo(0, 10 + fl); ctx.lineTo(5, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,200,0.9)';
  ctx.beginPath(); ctx.moveTo(-2.5, 10); ctx.lineTo(0, 10 + fl * 0.5); ctx.lineTo(2.5, 10); ctx.closePath(); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowColor = col; ctx.shadowBlur = 16;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(0, -19); ctx.lineTo(6, -5); ctx.lineTo(17, 7); ctx.lineTo(17, 12); ctx.lineTo(6, 9);
  ctx.lineTo(0, 13); ctx.lineTo(-6, 9); ctx.lineTo(-17, 12); ctx.lineTo(-17, 7); ctx.lineTo(-6, -5);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(3, 6); ctx.lineTo(-3, 6); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(0, -4, 2.6, 5, 0, 0, TAU); ctx.fill();
  ctx.restore();
}

function drawEnemy(e) {
  const c = e.flash > 0 ? '#ffffff' : e.col, dark = '#14061f';
  ctx.fillStyle = c;
  switch (e.type) {
    case 'drone':
      ctx.beginPath();
      ctx.moveTo(e.x, e.y + e.r); ctx.lineTo(e.x + e.r, e.y - e.r * 0.6); ctx.lineTo(e.x, e.y - e.r * 0.15); ctx.lineTo(e.x - e.r, e.y - e.r * 0.6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(e.x, e.y + e.r * 0.15, e.r * 0.22, 0, TAU); ctx.fill();
      break;
    case 'zig':
      poly(e.x, e.y, 4, e.r, e.t * 4); ctx.fill();
      ctx.fillStyle = dark; poly(e.x, e.y, 4, e.r * 0.45, -e.t * 4); ctx.fill();
      break;
    case 'gunner': {
      poly(e.x, e.y, 6, e.r, Math.PI / 6); ctx.fill();
      ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 0.55, 0, TAU); ctx.fill();
      const a = P ? aimAt(e) : Math.PI / 2;
      ctx.fillStyle = e.fireCd < 0.4 ? '#ffffff' : '#e0aaff';
      ctx.beginPath(); ctx.arc(e.x + Math.cos(a) * 4, e.y + Math.sin(a) * 4, e.r * 0.25, 0, TAU); ctx.fill();
      break;
    }
    case 'dasher': {
      if (e.phase === 1) {
        ctx.strokeStyle = hexA('#06d6a0', 0.25 + 0.25 * Math.sin(e.t * 40));
        ctx.lineWidth = 2; ctx.setLineDash([6, 8]);
        ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x + Math.cos(e.ang) * 500, e.y + Math.sin(e.ang) * 500); ctx.stroke();
        ctx.setLineDash([]);
        if (Math.floor(e.t * 12) % 2) ctx.fillStyle = '#ffffff';
      }
      ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.ang);
      ctx.beginPath(); ctx.moveTo(e.r * 1.3, 0); ctx.lineTo(-e.r, e.r); ctx.lineTo(-e.r * 0.4, 0); ctx.lineTo(-e.r, -e.r); ctx.closePath(); ctx.fill();
      ctx.restore();
      break;
    }
    case 'splitter':
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, TAU); ctx.fill();
      ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 0.6, 0, TAU); ctx.fill();
      ctx.fillStyle = c;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(e.x + s * e.r * 0.28, e.y, e.r * 0.22, 0, TAU); ctx.fill(); }
      break;
    case 'tank':
      rr(e.x - e.r, e.y - e.r * 0.75, e.r * 2, e.r * 1.5, 7); ctx.fill();
      ctx.fillStyle = dark; rr(e.x - e.r * 0.6, e.y - e.r * 0.4, e.r * 1.2, e.r * 0.8, 5); ctx.fill();
      ctx.fillStyle = c; ctx.fillRect(e.x - 4, e.y + e.r * 0.4, 8, e.r * 0.7);
      break;
    case 'boss':
      drawBoss(e, c, dark);
      break;
  }
  if (e.type !== 'boss' && e.maxHp > 2 && e.hp < e.maxHp) {
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2, 3);
    ctx.fillStyle = e.col; ctx.fillRect(e.x - e.r, e.y - e.r - 8, e.r * 2 * (e.hp / e.maxHp), 3);
  }
}
function drawBoss(e, c, dark) {
  const r = e.r, pulse = 0.5 + 0.5 * Math.sin(T * 6);
  ctx.save();
  ctx.shadowColor = e.col; ctx.shadowBlur = 25;
  ctx.fillStyle = c;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(e.x + s * r * 0.5, e.y - r * 0.4); ctx.lineTo(e.x + s * r * 2, e.y - r * 0.1);
    ctx.lineTo(e.x + s * r * 1.7, e.y + r * 0.5); ctx.lineTo(e.x + s * r * 0.6, e.y + r * 0.6);
    ctx.closePath(); ctx.fill();
  }
  poly(e.x, e.y, 8, r, T * 0.5); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = dark; poly(e.x, e.y, 8, r * 0.7, T * 0.5); ctx.fill();
  ctx.fillStyle = e.hp < e.maxHp * 0.4 ? '#ff0040' : '#ffd23f';
  ctx.globalAlpha = 0.6 + 0.4 * pulse;
  ctx.beginPath(); ctx.arc(e.x, e.y, r * (0.3 + 0.08 * pulse), 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawPickup(p) {
  const bob = Math.sin(p.t * 5) * 2;
  if (p.type === 'coin') {
    const sx = Math.abs(Math.cos(p.t * 5)) * 0.8 + 0.2;
    ctx.save(); ctx.translate(p.x, p.y + bob); ctx.scale(sx, 1); coinIcon(0, 0, 6); ctx.restore();
    return;
  }
  const col = PCOL[p.type];
  ctx.save();
  ctx.shadowColor = col; ctx.shadowBlur = 14;
  ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.fillStyle = hexA(col, 0.25);
  ctx.beginPath(); ctx.arc(p.x, p.y + bob, 13, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  if (p.type === 'H') heart(p.x, p.y + bob + 1, 6, true);
  else txt(p.type, p.x, p.y + bob + 1, 15, '#ffffff', 'center', '900');
  ctx.restore();
}

function drawWorld() {
  for (const p of pickups) drawPickup(p);
  for (const e of enemies) drawEnemy(e);

  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const b of bullets) {
    ctx.strokeStyle = b.col; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  if (P && !P.dead) {
    if (!(P.inv > 0 && Math.floor(P.inv * 12) % 2)) drawShip(P.x, P.y, skinCol(), 1, P.tilt);
    if (P.shield > 0) {
      const a = P.shield < 2 ? (Math.floor(P.shield * 8) % 2 ? 0.2 : 0.6) : 0.6;
      ctx.strokeStyle = hexA('#4dff88', a); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(P.x, P.y, 28 + Math.sin(T * 8) * 2, 0, TAU); ctx.stroke();
      ctx.fillStyle = hexA('#4dff88', 0.08); ctx.fill();
    }
  }

  ctx.globalCompositeOperation = 'lighter';
  for (const b of ebullets) {
    ctx.fillStyle = hexA(b.col, 0.35); ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.9, 0, TAU); ctx.fill();
    ctx.fillStyle = b.col; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.45, 0, TAU); ctx.fill();
  }
  for (const p of parts) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.col;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  for (const r of rings) {
    const k = 1 - r.life / r.max;
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = r.col; ctx.lineWidth = 3 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.maxR * (0.2 + 0.8 * k), 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  for (const t of texts) {
    ctx.globalAlpha = clamp(t.life / 0.5, 0, 1);
    txt(t.t, t.x, t.y, t.size, t.col, 'center', '900');
  }
  ctx.globalAlpha = 1;
}

function drawHUD() {
  const y0 = safeTop + 12, x0 = safeL, x1 = W - safeR;
  txt(score.toLocaleString(), x0 + 16, y0 + 14, 26, '#ffffff', 'left', '900');
  for (let i = 0; i < P.maxHp; i++) heart(x0 + 24 + i * 22, y0 + 44, 8, i < P.hp);
  // weapon power pips
  txt('PWR', x0 + 16, y0 + 66, 11, 'rgba(255,255,255,0.6)', 'left', '700');
  for (let i = 0; i < 5; i++) { ctx.fillStyle = i < P.wlvl ? skinCol() : 'rgba(255,255,255,0.15)'; ctx.fillRect(x0 + 46 + i * 11, y0 + 62, 8, 8); }
  // timers
  let ty = y0 + 84;
  for (const [k, v, max] of [['S', P.shield, 7], ['M', P.magnet, 9]]) {
    if (v > 0) {
      txt(k, x0 + 20, ty, 12, PCOL[k], 'center', '900');
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x0 + 30, ty - 3, 60, 6);
      ctx.fillStyle = PCOL[k]; ctx.fillRect(x0 + 30, ty - 3, 60 * clamp(v / max, 0, 1), 6);
      ty += 16;
    }
  }
  // pause button
  const px = x1 - 46, py = y0;
  addBtn({ x: px - 12, y: py - 12, w: 58, h: 58, cb: pauseGame });
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2;
  rr(px, py, 32, 32, 9); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(px + 11, py + 9, 4, 14); ctx.fillRect(px + 18, py + 9, 4, 14);
  // coins + wave
  coinIcon(x1 - 66, y0 + 16, 7);
  txt(String(runCoins), x1 - 78, y0 + 17, 16, '#ffd23f', 'right', '800');
  if (wave > 0) txt('WAVE ' + wave, W / 2, y0 + 12, 13, 'rgba(255,255,255,0.6)', 'center', '800');
  if (mult > 1) {
    txt('x' + mult, W / 2, y0 + 36, 24, '#ffd23f', 'center', '900');
    ctx.fillStyle = 'rgba(255,210,63,0.25)'; ctx.fillRect(W / 2 - 30, y0 + 52, 60, 3);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(W / 2 - 30, y0 + 52, 60 * clamp(comboTimer / 2.2, 0, 1), 3);
  }
  if (boss && !boss.dead) {
    // starts right of the hearts so the two never overlap
    const bx = Math.max(x0 + 160, W / 2 - 250), bw = Math.min(x1 - 20, W / 2 + 250) - bx, by = safeTop + 86;
    txt('BOSS', bx, by - 9, 11, '#ff2e63', 'left', '900');
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(bx, by, bw, 7);
    ctx.fillStyle = '#ff2e63'; ctx.fillRect(bx, by, bw * clamp(boss.hp / boss.maxHp, 0, 1), 7);
  }
}

function drawSlowMoOverlay() {
  const k = clamp((1 - timeScale) / 0.8, 0, 1);
  if (k < 0.05) return;
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, Math.max(H * 0.75, W * 0.6));
  g.addColorStop(0, 'rgba(40,80,255,0)');
  g.addColorStop(1, `rgba(40,80,255,${0.35 * k})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (started && state === 'play') {
    ctx.globalAlpha = k * (0.6 + 0.4 * Math.sin(T * 5));
    txt('SLOW-MO', W / 2, H - 22 - safeB, 13, '#8ab4ff', 'center', '900');
    ctx.globalAlpha = 1;
  }
}

function drawTutorial() {
  ctx.fillStyle = 'rgba(5,1,15,0.45)'; ctx.fillRect(0, 0, W, H);
  const hx = W / 2 + Math.sin(T * 2.5) * 70, hy = H * 0.62;
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; ctx.setLineDash([5, 7]);
  ctx.beginPath(); ctx.moveTo(W / 2 - 80, hy); ctx.lineTo(W / 2 + 80, hy); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(hx, hy, 16 + Math.sin(T * 5) * 2, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath(); ctx.arc(hx, hy, 26 + Math.sin(T * 5) * 3, 0, TAU); ctx.stroke();
  const ty = Math.max(H * (short ? 0.27 : 0.34), safeTop + 24);
  txt(MOUSE ? 'HOLD & DRAG' : 'DRAG ANYWHERE', W / 2, ty, 26, '#ffffff', 'center', '900');
  txt(MOUSE ? 'or use Arrow keys / WASD' : 'to move & shoot', W / 2, ty + 30, 17, 'rgba(255,255,255,0.8)', 'center', '600');
  txt(MOUSE ? 'LET GO = SLOW-MO' : 'LIFT FINGER = SLOW-MO', W / 2, ty + (short ? 62 : 74), 19, '#8ab4ff', 'center', '900');
  txt('dodge bullets in slow motion', W / 2, ty + (short ? 86 : 100), 14, 'rgba(138,180,255,0.8)', 'center', '600');
}

function drawBanner() {
  if (!banner) return;
  const a = clamp(Math.min(banner.life, 2.2 - banner.life) * 4, 0, 1);
  const s = 1 + Math.max(0, banner.life - 1.95) * 2;
  ctx.save(); ctx.globalAlpha = a;
  ctx.translate(W / 2, H * 0.4); ctx.scale(s, s);
  ctx.shadowColor = banner.col; ctx.shadowBlur = 20;
  txt(banner.t, 0, 0, 38, banner.col, 'center', '900');
  ctx.shadowBlur = 0;
  if (banner.sub) txt(banner.sub, 0, 34, 16, 'rgba(255,255,255,0.85)', 'center', '700');
  ctx.restore();
}

function neonTitle(t, x, y, size, col) {
  ctx.save();
  ctx.shadowColor = col; ctx.shadowBlur = 24;
  txt(t, x, y, size, col, 'center', '900');
  ctx.shadowBlur = 6;
  txt(t, x, y, size, '#ffffff', 'center', '900');
  ctx.restore();
}

function topCoins() {
  coinIcon(W - 24 - safeR, safeTop + 26, 8);
  txt(save.coins.toLocaleString(), W - 38 - safeR, safeTop + 27, 18, '#ffd23f', 'right', '800');
}
function soundBtn(x = 14 + safeL, y = safeTop + 10) {
  addBtn({ x: x - 8, y: y - 8, w: 52, h: 52, cb: () => setMuted(!save.muted) });
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2; rr(x, y, 36, 36, 10); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(x + 8, y + 14); ctx.lineTo(x + 13, y + 14); ctx.lineTo(x + 19, y + 8); ctx.lineTo(x + 19, y + 28); ctx.lineTo(x + 13, y + 22); ctx.lineTo(x + 8, y + 22); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#ffffff';
  if (save.muted) { ctx.beginPath(); ctx.moveTo(x + 23, y + 13); ctx.lineTo(x + 30, y + 23); ctx.moveTo(x + 30, y + 13); ctx.lineTo(x + 23, y + 23); ctx.stroke(); }
  else { ctx.beginPath(); ctx.arc(x + 20, y + 18, 6, -0.9, 0.9); ctx.stroke(); ctx.beginPath(); ctx.arc(x + 20, y + 18, 10, -0.9, 0.9); ctx.stroke(); }
}

function drawMenu() {
  soundBtn(); topCoins();
  const h = short ? 320 : Math.max(580, areaH());
  fit(short ? 560 : 300, h, () => {
    let lx = 150, bx = 150, ty = h * 0.16, shipY = h * 0.45, bestY = h * 0.565, by = h * 0.61;
    if (short) { lx = 140; bx = 440; ty = 48; shipY = 220; bestY = 296; by = 63; }
    neonTitle('SKY', lx, ty, 58, '#38e8ff');
    neonTitle('RAKSHAK', lx, ty + 58, short ? 46 : 52, '#ff2e63');
    txt('Touch to fight. Let go to slow time.', lx, ty + 102, 14, 'rgba(255,255,255,0.7)', 'center', '600');
    drawShip(lx, shipY + Math.sin(T * 2) * (short ? 5 : 8), skinCol(), short ? 1.8 : 2.2, Math.sin(T * 1.3) * 0.3);
    if (save.best > 0) txt('BEST  ' + save.best.toLocaleString(), lx, bestY, 16, '#ffd23f', 'center', '800');
    button(bx - 110, by, 220, 62, 'PLAY', () => newGame(), '#38e8ff', 26);
    button(bx - 110, by + 76, 220, 52, 'UPGRADES', () => { state = 'shop'; }, '#c77dff', 20);
    const today = new Date().toDateString();
    if (save.lastDaily !== today) {
      const pulse = 1 + Math.sin(T * 5) * 0.03, sparkle = menuBurst(bx, by + 168, '#ffd23f', 40, 250);
      ctx.save(); ctx.translate(bx, by + 168); ctx.scale(pulse, pulse); ctx.translate(-bx, -(by + 168));
      button(bx - 110, by + 142, 220, 52, 'DAILY GIFT  +100', () => {
        save.lastDaily = today; save.coins += 100; store();
        sfx.power(); sparkle();
      }, '#ffd23f', 18);
      ctx.restore();
    }
  });
}

function drawShop() {
  soundBtn(); topCoins();
  // one column, or upgrades left + ships right when there is little height
  const extra = short ? 0 : clamp(areaH() - 596, 0, 24);
  const w = short ? clamp(areaW(), 640, 860) : clamp(areaW(), 368, 480);
  const h = short ? clamp(areaH(), 344, 384) : 596 + extra;
  fit(w, h, () => {
    neonTitle('UPGRADES', w / 2, short ? 26 : 62 + extra / 2, short ? 28 : 34, '#c77dff');
    const pw = short ? (w - 20) / 2 : w, sx = short ? pw + 20 : 0;
    const top = short ? 60 : 98 + extra, step = short ? (h - top - 64) / 3 : 72;
    let y = top;
    for (const u of UPG) {
      const lvl = save.up[u.k], by = y + 14, bx = pw - 110;
      ctx.fillStyle = 'rgba(255,255,255,0.05)'; rr(0, y, pw, 64, 12); ctx.fill();
      txt(u.name, 14, y + 20, 16, '#ffffff', 'left', '900');
      txt(u.desc, 14, y + 40, 12, 'rgba(255,255,255,0.6)', 'left', '600');
      for (let i = 0; i < u.max; i++) { ctx.fillStyle = i < lvl ? '#c77dff' : 'rgba(255,255,255,0.15)'; ctx.fillRect(14 + i * 16, y + 52, 12, 5); }
      if (lvl >= u.max) button(bx, by, 98, 36, 'MAX', null, '#4dff88', 15, true);
      else {
        const cost = u.costs[lvl], ok = save.coins >= cost, sparkle = menuBurst(bx + 49, by + 18, '#c77dff', 25, 180);
        button(bx, by, 98, 36, '● ' + cost, () => {
          save.coins -= cost; save.up[u.k]++; store(); sfx.power(); sparkle();
        }, '#ffd23f', 15, !ok);
      }
      y += step;
    }
    if (short) y = top - 4;
    txt('SHIPS', sx + pw / 2, y + 16, 16, 'rgba(255,255,255,0.8)', 'center', '900');
    y += 34;
    const cw = pw / SKINS.length;
    SKINS.forEach((s, i) => {
      const cx = sx + cw * i + cw / 2, cy = y, owned = save.skins.includes(i), sel = save.skin === i;
      const sparkle = menuBurst(cx, cy + 36, s.c, 30, 180);
      ctx.fillStyle = sel ? hexA(s.c, 0.2) : 'rgba(255,255,255,0.05)';
      rr(cx - cw / 2 + 3, cy, cw - 6, 96, 10); ctx.fill();
      if (sel) { ctx.strokeStyle = s.c; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.globalAlpha = owned ? 1 : 0.45;
      drawShip(cx, cy + 36, s.c, 1.2, 0);
      ctx.globalAlpha = 1;
      if (owned) txt(sel ? 'USING' : s.n, cx, cy + 78, 11, sel ? s.c : '#ffffff', 'center', '800');
      else { coinIcon(cx - 18, cy + 78, 5); txt(String(s.cost), cx + 4, cy + 78, 12, save.coins >= s.cost ? '#ffd23f' : 'rgba(255,210,63,0.45)', 'center', '800'); }
      addBtn({
        x: cx - cw / 2, y: cy, w: cw, h: 96, cb: () => {
          if (owned) { save.skin = i; store(); }
          else if (save.coins >= s.cost) { save.coins -= s.cost; save.skins.push(i); save.skin = i; store(); sfx.power(); sparkle(); }
        },
      });
    });
    button(sx + pw / 2 - 90, y + 118, 180, 52, 'BACK', () => { state = 'menu'; }, '#38e8ff', 20);
  });
}

function drawPause() {
  ctx.fillStyle = 'rgba(5,1,15,0.75)'; ctx.fillRect(0, 0, W, H);
  fit(260, 296, () => {
    neonTitle('PAUSED', 130, 28, 44, '#38e8ff');
    txt('SCORE  ' + score.toLocaleString(), 130, 66, 16, 'rgba(255,255,255,0.75)', 'center', '800');
    button(20, 92, 220, 60, 'RESUME', () => { state = 'play'; }, '#4dff88', 24);
    button(20, 168, 220, 52, 'HOME', () => { endRunEarly(); state = 'menu'; }, '#ff2e63', 20);
    soundBtn(112, 242);
  });
}
function endRunEarly() {
  // leaving mid-run still banks the coins collected so far
  save.coins += runCoins; runCoins = 0;
  if (score > save.best) save.best = score;
  store();
}

function drawOver() {
  ctx.fillStyle = `rgba(5,1,15,${Math.min(0.8, overT * 2)})`; ctx.fillRect(0, 0, W, H);
  const h = short ? 256 : Math.max(520, areaH());
  fit(short ? 560 : 300, h, () => {
    let sx = 150, bx = 150, titleY = h * 0.2, y = h * 0.3, by = h * 0.61;
    if (short) { sx = 140; bx = 440; titleY = 26; y = 86; by = 104; }
    neonTitle('GAME OVER', short ? 280 : 150, titleY, 42, '#ff2e63');
    txt('SCORE', sx, y, 14, 'rgba(255,255,255,0.6)', 'center', '800');
    txt(score.toLocaleString(), sx, y + 36, 46, '#ffffff', 'center', '900');
    if (isNewBest) {
      ctx.save(); ctx.translate(sx, y + 78); ctx.scale(1 + Math.sin(T * 6) * 0.06, 1 + Math.sin(T * 6) * 0.06);
      neonTitle('NEW BEST!', 0, 0, 22, '#ffd23f'); ctx.restore();
    } else txt('BEST  ' + save.best.toLocaleString(), sx, y + 78, 16, '#ffd23f', 'center', '800');
    txt(`Wave ${wave}   •   ${kills} kills`, sx, y + 112, 15, 'rgba(255,255,255,0.75)', 'center', '700');
    coinIcon(sx - 32, y + 144, 8);
    txt('+' + runCoins, sx - 18, y + 145, 20, '#ffd23f', 'left', '900');
    if (overT > 0.7) {
      button(bx - 110, by, 220, 62, 'PLAY AGAIN', () => newGame(), '#38e8ff', 24);
      button(bx - 110, by + 76, 105, 50, 'UPGRADES', () => { state = 'shop'; }, '#c77dff', 15);
      button(bx + 5, by + 76, 105, 50, 'HOME', () => { state = 'menu'; }, '#ff2e63', 15);
    }
  });
}

function render() {
  buttons = [];
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  ctx.fillStyle = bgGrad; ctx.fillRect(0, 0, W, H);
  ctx.save();
  if (shake > 0) ctx.translate(rand(-shake, shake) * 0.5, rand(-shake, shake) * 0.5);
  for (const s of stars) {
    ctx.globalAlpha = s.a;
    ctx.fillStyle = '#ffffff';
    const stretch = (state === 'play' && timeScale > 0.8) ? s.s * 0.03 : 0;
    ctx.fillRect(s.x, s.y, s.r, s.r + stretch);
  }
  ctx.globalAlpha = 1;
  const inRun = state === 'play' || state === 'dying' || state === 'paused' || state === 'over';
  if (inRun) drawWorld();
  else if (parts.length) {
    ctx.globalCompositeOperation = 'lighter';
    for (const p of parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.col; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();

  if (inRun) {
    drawSlowMoOverlay();
    if (state !== 'over' && state !== 'paused') drawHUD();
    if (state === 'play' && !started) drawTutorial();
    drawBanner();
  }
  if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash * 0.5})`; ctx.fillRect(0, 0, W, H); }
  if (state === 'menu') drawMenu();
  else if (state === 'shop') drawShop();
  else if (state === 'paused') { buttons = []; drawPause(); }
  else if (state === 'over') { buttons = []; drawOver(); }
}

// ---------- Input ----------
function toLocal(e) {
  const r = cv.getBoundingClientRect();
  if (turned) return { x: (e.clientY - r.top) / scale, y: (r.right - e.clientX) / scale };
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
}
function hitButton(p) {
  for (let i = buttons.length - 1; i >= 0; i--) {
    const b = buttons[i];
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b;
  }
  return null;
}
function pauseGame() { if (state === 'play') { state = 'paused'; touching = false; } }

cv.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  initAudio();
  const p = toLocal(e);
  const b = hitButton(p);
  if (state === 'play') {
    if (b) { b.cb(); return; }
    if (touching) return;
    touching = true; pid = e.pointerId; lastPtr = p;
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (!started) { started = true; startWave(1); }
    return;
  }
  if (b && b.cb) { sfx.click(); b.cb(); }
});
cv.addEventListener('pointermove', (e) => {
  if (!touching || e.pointerId !== pid || state !== 'play') return;
  const p = toLocal(e);
  if (lastPtr) { P.x += (p.x - lastPtr.x) * 1.2; P.y += (p.y - lastPtr.y) * 1.2; clampPlayer(); }
  lastPtr = p;
});
function release(e) { if (e.pointerId === pid) { touching = false; pid = null; } }
// Android browsers: real fullscreen + landscape lock. Only allowed from a tap, and
// iPhones do not support it at all; there the turned canvas does the job.
function goLandscape() {
  const el = document.documentElement, so = window.screen && screen.orientation;
  if (!TOUCH || window.Capacitor || !so || !so.lock || !el.requestFullscreen) return;
  const lock = () => so.lock('landscape').catch(() => { /* not supported here */ });
  if (document.fullscreenElement) { lock(); return; }
  el.requestFullscreen({ navigationUI: 'hide' }).then(lock).catch(() => { /* refused: stay turned */ });
}
cv.addEventListener('pointerup', (e) => {
  initAudio(); // phones only unlock sound when the finger lifts
  if (!document.fullscreenElement && !(state === 'play' && started)) goLandscape();
  release(e);
});
cv.addEventListener('pointercancel', release);
cv.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'play') pauseGame(); else if (state === 'paused') state = 'play'; }
  if ((e.code === 'Enter' || e.code === 'Space') && (state === 'menu' || (state === 'over' && overT > 0.7))) { initAudio(); newGame(); }
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  initAudio();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (!TOUCH) pauseGame(); }); // phones use visibilitychange
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pauseGame(); if (AC) AC.suspend(); }
  else if (AC) AC.resume();
});
window.addEventListener('resize', resize);
// iOS reports the old size right after a rotation, so measure again once it settles
window.addEventListener('orientationchange', () => { for (const ms of [100, 350, 700]) setTimeout(resize, ms); });
if (window.visualViewport) visualViewport.addEventListener('resize', resize);
document.addEventListener('fullscreenchange', resize);
// notch / navigation-bar insets can change without any resize event
if (window.ResizeObserver) new ResizeObserver(resize).observe(safeProbe, { box: 'border-box' });
// iOS ignores user-scalable=no: block pinch zoom
document.addEventListener('gesturestart', (e) => e.preventDefault());

// Android hardware back button (Capacitor App plugin)
try {
  const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (App) App.addListener('backButton', () => {
    if (state === 'play') pauseGame();
    else if (state === 'paused') state = 'play';
    else if (state === 'shop' || state === 'over') state = 'menu';
    else App.exitApp();
  });
} catch (e) { /* not running in the app */ }

// ---------- Main loop ----------
resize();
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

})();
