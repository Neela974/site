"use strict";

/* =====================================================
   PAVÉS DE PARIS – jeu de plateforme en pixel art
   ===================================================== */

const canvas = document.getElementById("jeu");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;
const W = canvas.width;   // 960
const H = canvas.height;  // 540

// ---------- Constantes du niveau ----------
const GROUND_Y = 460;
const WORLD_W = 6200;
const ARENA_X = WORLD_W - W;   // début de l'arène du boss
const GRAVITY = 0.6;
const XP_PAR_NIVEAU = 80;
const NB_TROUSSES = 3;         // nombre de trousses de secours au départ
const SOIN_TROUSSE = 2;        // PV rendus par une trousse
const MAX_AMMO = 20;           // taille maximale du sac de pierres

// Le sol (les espaces vides = trous / bouches d'égout)
const GROUND = [
  { x0: 0,    x1: 1400 },
  { x0: 1560, x1: 2800 },
  { x0: 2980, x1: WORLD_W }
];

// Plateformes en briques (on peut les traverser par en dessous)
const PLATFORMS = [
  { x: 520,  y: 370, w: 160 },
  { x: 800,  y: 320, w: 120 },
  { x: 1150, y: 370, w: 200 },
  { x: 1400, y: 340, w: 160 },
  { x: 1850, y: 370, w: 160 },
  { x: 2100, y: 320, w: 120 },
  { x: 2400, y: 350, w: 200 },
  { x: 2780, y: 350, w: 240 },
  { x: 3300, y: 370, w: 160 },
  { x: 3560, y: 320, w: 120 },
  { x: 3900, y: 360, w: 200 },
  { x: 4200, y: 320, w: 120 },
  { x: 4500, y: 370, w: 160 },
  { x: 4800, y: 330, w: 200 }
];

function hasGround(x) {
  return GROUND.some(g => x >= g.x0 && x <= g.x1);
}

function makeRng(seed) {
  let s = seed;
  return function () {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// petit générateur de hasard déterministe (pour placer les incendies toujours au même endroit)
function hash3(a, b, c) {
  let h = Math.imul(a + 3, 374761393) ^ Math.imul(b + 17, 668265263) ^ Math.imul(c + 91, 2147483629);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function rectHit(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/* =====================================================
   SONS (petits bips générés, aucun fichier nécessaire)
   ===================================================== */
let audioCtx = null;
function initAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
}
function beep(freq, dur, type, vol, slide) {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.linearRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol || 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start(t);
    o.stop(t + dur);
  } catch (e) { /* on ignore */ }
}

/* =====================================================
   ENTRÉES CLAVIER / TACTILE
   ===================================================== */
const keys = {};
const press = {};
function clearPress() { for (const k in press) delete press[k]; }

window.addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  if (!keys[k]) press[k] = true;
  keys[k] = true;
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
  initAudio();
});
window.addEventListener("keyup", e => { keys[e.key.toLowerCase()] = false; });
window.addEventListener("blur", () => { for (const k in keys) keys[k] = false; });

document.querySelectorAll("[data-key]").forEach(btn => {
  const k = btn.dataset.key;
  const down = e => { e.preventDefault(); initAudio(); if (!keys[k]) press[k] = true; keys[k] = true; };
  const up = e => { e.preventDefault(); keys[k] = false; };
  btn.addEventListener("pointerdown", down);
  ["pointerup", "pointerleave", "pointercancel"].forEach(ev => btn.addEventListener(ev, up));
});
canvas.addEventListener("pointerdown", () => {
  initAudio();
  if (state !== "play") startGame();
});

/* =====================================================
   SPRITES PIXEL ART
   ===================================================== */
function drawSprite(rows, pal, x, y, scale, flip) {
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  ctx.save();
  x = Math.round(x); y = Math.round(y);
  if (flip) { ctx.translate(x + w * scale, y); ctx.scale(-1, 1); }
  else ctx.translate(x, y);
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j];
    for (let i = 0; i < row.length; i++) {
      const c = row[i];
      if (c === ".") continue;
      ctx.fillStyle = pal[c];
      ctx.fillRect(i * scale, j * scale, scale, scale);
    }
  }
  ctx.restore();
}

// --- Le manifestant : casquette, lunettes de soleil, foulard, hoodie, sneakers ---
const PAL_PLAYER = {
  K: "#14121c", S: "#e8b88a", R: "#c0392b",
  O: "#ff9f1c", W: "#f5f5f5", B: "#2c3e50"
};
const PL_TOP = [
  "...KKKKK....",
  "..KKKKKKK...",
  "..KKKKKKKKK.",
  "...SSSSSS...",
  "...KKKKKKK..",
  "...RRRRRR...",
  "..RRRRRRRR..",
  "..OOOOOOOO..",
  ".OOOOOOOOOO.",
  ".OOWWWWWWOO.",
  ".OOOOOOOOOO.",
  ".SOOOOOOOOS.",
  "..BBBBBBBB.."
];
const PL_LEGS = {
  a: ["..BBB..BBB..", "..BBB..BBB..", ".WWWW..WWWW."],
  b: ["...BB..BB...", "..BB....BB..", ".WWW....WWW."],
  c: ["..BBBB.BBB..", ".BBB....BBB.", "WWW......WWW"]
};
const PLAYER_FRAMES = {
  a: PL_TOP.concat(PL_LEGS.a),
  b: PL_TOP.concat(PL_LEGS.b),
  c: PL_TOP.concat(PL_LEGS.c)
};

// --- Pigeon ---
const PAL_PIGEON = { d: "#7b8794", y: "#f0a030", k: "#111111", g: "#aab4be", p: "#6f5aa8" };
const SPR_PIGEON = [
  "......dd..",
  ".....ddddy",
  ".....dkdd.",
  "..ggggppg.",
  ".gggggggg.",
  "gggggggg..",
  ".ggggggg..",
  "...y..y..."
];

// --- Boss : CRS en tenue anti-émeute ---
const PAL_BOSS = { N: "#1d2b4f", V: "#7ec8f0", A: "#2b3f6e", L: "#4a66a3", K: "#0d1326" };
const PAL_WHITE = { N: "#fff", V: "#fff", A: "#fff", L: "#fff", K: "#fff" };
const SPR_BOSS = [
  "...NNNNNNN....",
  "..NNNNNNNNN...",
  "..NNNNNNNNN...",
  "..NVVVVVVVN...",
  "..NVVVVVVVN...",
  "..NNNNNNNNN...",
  "...KKKKKKK....",
  ".AAAAAAAAAAA..",
  "AAAAAAAAAAAAA.",
  "AAAALLLLAAAAA.",
  "AAAALLLLAAAAA.",
  "AAAAAAAAAAAAA.",
  ".AAAAAAAAAAA..",
  ".NNNNNNNNNNN..",
  ".NNNNNNNNNNN..",
  ".NNNN...NNNN..",
  ".NNNN...NNNN..",
  ".NNNN...NNNN..",
  ".NNNN...NNNN..",
  ".KKKK...KKKK..",
  "KKKKK...KKKKK."
];

const HEART = [
  ".XX..XX.",
  "XHXXXXXX",
  "XXXXXXXX",
  ".XXXXXX.",
  "..XXXX..",
  "...XX..."
];

// --- Trousse de secours (icône du HUD) ---
function drawMedkit(x, y, full) {
  x = Math.round(x); y = Math.round(y);
  const body = full ? "#f4f4f4" : "#4a4a55";
  // poignée
  ctx.fillStyle = "#000"; ctx.fillRect(x + 8, y - 6, 12, 6);
  ctx.fillStyle = body;   ctx.fillRect(x + 10, y - 4, 8, 4);
  // boîte
  ctx.fillStyle = "#000"; ctx.fillRect(x - 1, y - 1, 30, 24);
  ctx.fillStyle = body;   ctx.fillRect(x, y, 28, 22);
  ctx.fillStyle = full ? "#d0d0d0" : "#3a3a44"; ctx.fillRect(x, y + 18, 28, 4);
  // croix
  ctx.fillStyle = full ? "#e63946" : "#2a2a33";
  ctx.fillRect(x + 11, y + 4, 6, 14);
  ctx.fillRect(x + 7, y + 8, 14, 6);
}

/* =====================================================
   EFFETS DE CHAOS : flammes, fumée, gaz lacrymogène
   ===================================================== */
function drawFlames(x, baseY, w, maxH, seed) {
  const cols = Math.max(2, Math.floor(w / 5));
  const cw = Math.ceil(w / cols);
  for (let k = 0; k < cols; k++) {
    const cx = Math.round(x + k * (w / cols));
    const wave = 0.5 + 0.5 * Math.sin(tick / 4 + k * 1.3 + seed);
    const edge = 1 - (Math.abs(k - (cols - 1) / 2) / cols) * 0.6;
    const h = Math.max(4, Math.round(maxH * (0.45 + 0.55 * wave) * edge));
    ctx.fillStyle = "#e8350f"; ctx.fillRect(cx, Math.round(baseY - h), cw, h);
    ctx.fillStyle = "#ff9f1c"; ctx.fillRect(cx + 1, Math.round(baseY - h * 0.7), Math.max(1, cw - 2), Math.round(h * 0.7));
    ctx.fillStyle = "#ffe066"; ctx.fillRect(cx + 2, Math.round(baseY - h * 0.4), Math.max(1, cw - 4), Math.round(h * 0.4));
  }
}

function drawSmoke(x, y, size) {
  for (let k = 0; k < 4; k++) {
    const t = ((tick * 0.5 + k * 28 + x) % 112) / 112;
    const s = size * (0.7 + t * 1.6);
    ctx.fillStyle = "rgba(40,40,45," + (0.38 * (1 - t)).toFixed(3) + ")";
    ctx.fillRect(
      Math.round(x + Math.sin(tick / 30 + k * 2 + x) * 10 * t + t * 14 - s / 2),
      Math.round(y - t * 110),
      Math.round(s), Math.round(s)
    );
  }
}

// Nuage de gaz lacrymogène
function gasRect(x, r) {
  return { x: x - r * 0.85, y: GROUND_Y - r * 1.1, w: r * 1.7, h: r * 1.1 };
}
function drawGasCloud(x, r, alpha) {
  ctx.fillStyle = "rgba(150,190,120," + alpha.toFixed(3) + ")";
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    ctx.arc(x + Math.sin(tick / 9 + k * 1.7 + x) * r * 0.45, GROUND_Y - r * (0.25 + 0.14 * k), r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Zones de gaz dans la rue : le nuage grossit, reste dense, puis se dissipe (cycle de 8 secondes)
const STREET_GAS = [
  { x: 950,  ph: 0 },
  { x: 1700, ph: 90 },
  { x: 2350, ph: 180 },
  { x: 3400, ph: 270 },
  { x: 4050, ph: 60 },
  { x: 4700, ph: 150 }
];
function streetGasLevel(g) {
  const t = (tick + g.ph) % 480;
  if (t < 120) return t / 120;
  if (t < 340) return 1;
  if (t < 460) return 1 - (t - 340) / 120;
  return 0;
}
function drawCanister(x) {
  ctx.fillStyle = "#3a3f4a"; ctx.fillRect(x - 5, GROUND_Y - 14, 10, 14);
  ctx.fillStyle = "#9aa3b0"; ctx.fillRect(x - 5, GROUND_Y - 14, 10, 3);
  ctx.fillStyle = "#c0392b"; ctx.fillRect(x - 5, GROUND_Y - 8, 10, 2);
}

/* =====================================================
   DÉCOR : bâtiments parisiens, tour Eiffel, rue
   ===================================================== */
const NAMES = ["CAFÉ", "TABAC", "BRASSERIE", "BOULANGERIE", "PHARMACIE", "FLEURISTE", "LIBRAIRIE", "BISTROT"];
const WALLS = ["#eadcb8", "#e3d3ab", "#efe6cc", "#d9cdb0", "#f0e1b9"];
const AWNINGS = ["#b03a2e", "#1e7a4f", "#1f3a6e", "#7d3c98"];

// Pancartes de manifestation accrochées aux balcons
const SIGNS = [
  { lines: ["NIQUE LA BAC,", "ON VEUT LE BAC"], bg: "#f4f1e6", fg: "#c0392b", size: 11 },
  { lines: ["MISKINA LA", "DÉMOCRATIE"],        bg: "#23232b", fg: "#f1f1f1", size: 12 },
  { lines: ["ACAB"],                              bg: "#e8e8e8", fg: "#111111", size: 22 },
  { lines: ["FUCK LE 17"],                        bg: "#ffd23f", fg: "#111111", size: 15 }
];

const NEAR = [];
(function () {
  const r = makeRng(7);
  const pick = a => a[Math.floor(r() * a.length)];
  let bx = -100;
  while (bx < WORLD_W * 0.55 + W + 300) {
    if (r() < 0.22) { bx += 110 + Math.floor(r() * 60); continue; } // petite rue
    const w = 230 + Math.floor(r() * 90);
    const n = NEAR.length;
    NEAR.push({
      x: bx, w: w, wall: pick(WALLS), awn: pick(AWNINGS), name: pick(NAMES),
      idx: n,
      sign: r() < 0.2 ? -1 : n % 4,   // quelle pancarte (ou aucune)
      roofFire: r() < 0.3             // toit en feu
    });
    bx += w + 2;
  }
})();

const FAR = [];
(function () {
  const r = makeRng(11);
  const cols = ["#b8c3d6", "#c2cad8", "#aeb9cf"];
  let bx = -100;
  while (bx < WORLD_W * 0.25 + W + 300) {
    const w = 120 + Math.floor(r() * 90);
    FAR.push({
      x: bx, w: w, h: 120 + Math.floor(r() * 70),
      col: cols[Math.floor(r() * cols.length)],
      fire: r() < 0.3
    });
    bx += w;
  }
})();

const CLOUDS = [
  { x: 80, y: 50, s: 8 }, { x: 380, y: 90, s: 6 }, { x: 650, y: 40, s: 9 },
  { x: 900, y: 100, s: 7 }, { x: 1150, y: 60, s: 8 }
];

const LAMPS  = [350, 980, 1720, 2380, 3300, 3950, 4600, 5150];
const TREES  = [660, 1250, 2050, 2650, 3500, 4350, 4950];
const MORRIS = [1080, 2200, 3700, 4750];
const METRO  = [1100, 3750];
const BINS   = [420, 1230, 2000, 3100, 3800, 4550];   // poubelles en feu

function drawEiffel(cx, baseY, height) {
  const step = 6, rows = Math.floor(height / step);
  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = "#8a7a74";
  for (let i = 0; i < rows; i++) {
    const t = i / rows;
    const y = baseY - height + i * step;
    const hw = Math.round(3 + 85 * Math.pow(t, 2.3));
    const leg = Math.max(5, Math.round(hw * 0.28));
    const bar = (t > 0.36 && t < 0.40) || (t > 0.66 && t < 0.71) || (t > 0.86 && t < 0.90);
    if (t < 0.5 || bar) {
      ctx.fillRect(Math.round(cx - hw), y, hw * 2, step);
    } else {
      ctx.fillRect(Math.round(cx - hw), y, leg, step);
      ctx.fillRect(Math.round(cx + hw - leg), y, leg, step);
      if (i % 4 === 0) ctx.fillRect(Math.round(cx - hw + leg), y, hw * 2 - leg * 2, 2);
    }
  }
  ctx.fillRect(Math.round(cx - 1), baseY - height - 22, 3, 22);
  ctx.restore();
}

function drawFarBuilding(b, sx) {
  sx = Math.round(sx);
  const top = GROUND_Y - b.h;
  ctx.fillStyle = b.col;
  ctx.fillRect(sx, top, b.w, b.h);
  ctx.fillStyle = "#8f9db3";
  ctx.fillRect(sx - 3, top - 14, b.w + 6, 14);
  ctx.fillStyle = "#9eabc0";
  for (let wx = sx + 8; wx < sx + b.w - 8; wx += 16) {
    for (let wy = top + 14; wy < GROUND_Y - 12; wy += 22) ctx.fillRect(wx, wy, 6, 10);
  }
  // incendie sur certains toits lointains
  if (b.fire) {
    ctx.fillStyle = "rgba(255,120,0,0.18)";
    ctx.fillRect(sx + Math.round(b.w * 0.15), top - 40, Math.round(b.w * 0.7), 36);
    drawFlames(sx + Math.round(b.w * 0.25), top - 4, Math.round(b.w * 0.5), 26, b.x);
    drawSmoke(sx + b.w / 2, top - 14, 12);
  }
}

// Fenêtres en feu d'un immeuble (même calcul que dans drawBuilding)
function fireWindows(b, sx, cb) {
  const w = b.w, top = GROUND_Y - 290;
  const nw = Math.max(3, Math.floor((w - 20) / 46));
  for (let f = 0; f < 4; f++) {
    for (let i = 0; i < nw; i++) {
      if (hash3(b.idx, f, i) % 100 < 16) {
        const wx = Math.round(sx + (i + 0.5) * w / nw - 10);
        const wy = top + 56 + f * 46 + 8;
        cb(wx, wy, f, i);
      }
    }
  }
}

function drawBanner(b, sx) {
  if (b.sign < 0) return;
  const s = SIGNS[b.sign];
  const size = s.size;
  const lineH = size + 3;
  const longest = Math.max.apply(null, s.lines.map(l => l.length));
  const bw = Math.round(longest * size * 0.62 + 16);
  const bh = s.lines.length * lineH + 12;
  const top = GROUND_Y - 290;
  const bx = Math.round(sx + b.w / 2 - bw / 2 + ((b.idx % 3) - 1) * 14);
  const by = top + 98;

  // cordes
  ctx.fillStyle = "#2a2a2a";
  ctx.fillRect(bx + 3, by - 8, 2, 8);
  ctx.fillRect(bx + bw - 5, by - 8, 2, 8);
  // toile
  ctx.fillStyle = "#000"; ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
  ctx.fillStyle = s.bg;   ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.fillRect(bx + Math.floor(bw / 3), by, 3, bh);
  ctx.fillRect(bx + Math.floor(bw * 2 / 3), by, 3, bh);
  // texte peint
  ctx.font = "bold " + size + "px 'Courier New', monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = s.fg;
  for (let i = 0; i < s.lines.length; i++) {
    ctx.fillText(s.lines[i], bx + bw / 2, by + 4 + size + i * lineH);
  }
}

function drawBuilding(b, sx) {
  const top = GROUND_Y - 290;
  const w = b.w;

  // mur en pierre de taille
  ctx.fillStyle = b.wall;
  ctx.fillRect(sx, top + 50, w, 240);
  ctx.fillStyle = "rgba(0,0,0,0.08)";
  ctx.fillRect(sx + w - 8, top + 50, 8, 240);

  // toit mansardé en zinc
  ctx.fillStyle = "#4a5870";
  ctx.beginPath();
  ctx.moveTo(sx - 6, top + 50);
  ctx.lineTo(sx + 16, top + 6);
  ctx.lineTo(sx + w - 16, top + 6);
  ctx.lineTo(sx + w + 6, top + 50);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#3b475c";
  ctx.fillRect(sx + 16, top + 2, w - 32, 6);

  // lucarnes
  const nd = Math.max(2, Math.floor(w / 80));
  for (let i = 0; i < nd; i++) {
    const dx = Math.round(sx + (i + 0.5) * w / nd - 11);
    ctx.fillStyle = "#e6dcc0"; ctx.fillRect(dx, top + 20, 22, 28);
    ctx.fillStyle = "#2a3b55"; ctx.fillRect(dx + 4, top + 26, 14, 22);
    ctx.fillStyle = "#3b475c"; ctx.fillRect(dx - 3, top + 16, 28, 6);
  }

  // cheminées
  ctx.fillStyle = "#a0624c";
  ctx.fillRect(sx + 22, top - 18, 16, 28);
  ctx.fillRect(sx + w - 48, top - 14, 16, 24);
  ctx.fillStyle = "#6b3e30";
  ctx.fillRect(sx + 20, top - 22, 20, 5);
  ctx.fillRect(sx + w - 50, top - 18, 20, 5);

  // toit en feu
  if (b.roofFire) {
    ctx.fillStyle = "rgba(255,120,0,0.16)";
    ctx.fillRect(sx + 20, top - 50, w - 40, 70);
    drawFlames(sx + 50, top + 12, w - 100, 40, b.idx);
  }

  // corniche
  ctx.fillStyle = "#cdbf9b";
  ctx.fillRect(sx - 4, top + 50, w + 8, 6);

  // étages
  const nw = Math.max(3, Math.floor((w - 20) / 46));
  for (let f = 0; f < 4; f++) {
    const fy = top + 56 + f * 46;
    for (let i = 0; i < nw; i++) {
      const wx = Math.round(sx + (i + 0.5) * w / nw - 10);
      const wy = fy + 8;
      ctx.fillStyle = "#b9a97f"; ctx.fillRect(wx - 2, wy - 2, 24, 36);
      ctx.fillStyle = "#2b3d5a"; ctx.fillRect(wx, wy, 20, 32);
      ctx.fillStyle = "#5f82b0"; ctx.fillRect(wx + 2, wy + 2, 6, 12);
      ctx.fillStyle = "#b9a97f"; ctx.fillRect(wx + 9, wy, 2, 32);
      if (f % 2 === 1) {
        ctx.fillStyle = "#486a8a";
        ctx.fillRect(wx - 7, wy, 4, 32);
        ctx.fillRect(wx + 23, wy, 4, 32);
      }
    }
    // balcon filant (5e et 2e étage)
    if (f === 0 || f === 3) {
      ctx.fillStyle = "#23232b";
      ctx.fillRect(sx - 2, fy + 38, w + 4, 4);
      ctx.fillRect(sx - 2, fy + 32, w + 4, 2);
      for (let x = sx; x < sx + w; x += 7) ctx.fillRect(x, fy + 33, 2, 6);
    }
    ctx.fillStyle = "#cdbf9b";
    ctx.fillRect(sx, fy + 44, w, 2);
  }

  // fenêtres en feu (vitres brisées + flammes + suie)
  fireWindows(b, sx, function (wx, wy) {
    ctx.fillStyle = "rgba(0,0,0,0.28)"; ctx.fillRect(wx - 2, wy - 16, 24, 16);   // suie au-dessus
    ctx.fillStyle = "#140d0b";          ctx.fillRect(wx, wy, 20, 32);              // fenêtre noircie
    ctx.fillStyle = "rgba(255,120,0,0.18)"; ctx.fillRect(wx - 8, wy - 8, 36, 48);  // halo
    drawFlames(wx, wy + 32, 20, 26, wx);
  });

  // pancarte de manifestation accrochée au balcon
  drawBanner(b, sx);

  // rez-de-chaussée : commerce
  const sy = top + 240;
  ctx.fillStyle = "#2c2733";
  ctx.fillRect(sx, sy, w, 50);
  const ns = Math.max(2, Math.floor(w / 90));
  for (let i = 0; i < ns; i++) {
    const vx = Math.round(sx + (i + 0.5) * w / ns - 32);
    ctx.fillStyle = "#7aa7c7"; ctx.fillRect(vx, sy + 20, 64, 30);
    ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.fillRect(vx + 4, sy + 22, 14, 26);
  }
  ctx.fillStyle = b.awn;
  ctx.fillRect(sx, sy + 2, w, 16);
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  for (let x = sx; x < sx + w; x += 16) ctx.fillRect(x, sy + 2, 8, 16);
  const pw = b.name.length * 8 + 14;
  ctx.fillStyle = "#111";
  ctx.fillRect(Math.round(sx + w / 2 - pw / 2), sy + 4, pw, 13);
  ctx.font = "bold 11px 'Courier New', monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff";
  ctx.fillText(b.name, Math.round(sx + w / 2), sy + 14);
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  g.addColorStop(0, "#5fb3f0");
  g.addColorStop(0.7, "#bfe3f7");
  g.addColorStop(1, "#ffe3b3");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // nuages pixel
  const span = W + 200;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  for (const c of CLOUDS) {
    const x = Math.round(((c.x - cam * 0.1) % span + span) % span - 100);
    const s = c.s;
    ctx.fillRect(x + s * 2, c.y, s * 6, s);
    ctx.fillRect(x, c.y + s, s * 10, s);
    ctx.fillRect(x + s, c.y + 2 * s, s * 8, s);
  }

  // tour Eiffel (très lointaine)
  drawEiffel(700 - cam * 0.05, GROUND_Y - 10, 440);

  // immeubles lointains (brume, certains en feu)
  for (const b of FAR) {
    const sx = b.x - cam * 0.25;
    if (sx > W || sx + b.w < 0) continue;
    drawFarBuilding(b, sx);
  }

  // immeubles haussmanniens
  for (const b of NEAR) {
    const sx = Math.round(b.x - cam * 0.55);
    if (sx > W || sx + b.w < -10) continue;
    drawBuilding(b, sx);
  }

  // fumée des incendies (passe séparée pour passer devant les immeubles voisins)
  for (const b of NEAR) {
    const sx = Math.round(b.x - cam * 0.55);
    if (sx > W + 60 || sx + b.w < -60) continue;
    fireWindows(b, sx, function (wx, wy) { drawSmoke(wx + 10, wy, 10); });
    if (b.roofFire) drawSmoke(sx + b.w / 2, GROUND_Y - 290 + 4, 18);
  }

  // voile de fumée sur toute la scène
  ctx.fillStyle = "rgba(70,55,50,0.13)";
  ctx.fillRect(0, 0, W, GROUND_Y);
}

/* ----- Mobilier urbain ----- */
function drawLamp(x) {
  const y = GROUND_Y;
  ctx.fillStyle = "#1f3b2e";
  ctx.fillRect(x - 3, y - 120, 6, 120);
  ctx.fillRect(x - 8, y - 8, 16, 8);
  ctx.fillRect(x - 6, y - 14, 12, 6);
  ctx.fillRect(x - 3, y - 124, 24, 4);
  ctx.fillRect(x + 18, y - 124, 4, 10);
  ctx.fillStyle = "#fff2b0";
  ctx.fillRect(x + 12, y - 114, 16, 14);
  ctx.fillStyle = "#1f3b2e";
  ctx.fillRect(x + 10, y - 118, 20, 4);
  ctx.fillRect(x + 10, y - 100, 20, 3);
}
function drawTree(x) {
  ctx.fillStyle = "#5a4030"; ctx.fillRect(x - 5, GROUND_Y - 80, 10, 80);
  ctx.fillStyle = "#3d7a37";
  ctx.fillRect(x - 40, GROUND_Y - 150, 80, 50);
  ctx.fillRect(x - 30, GROUND_Y - 172, 60, 30);
  ctx.fillRect(x - 48, GROUND_Y - 130, 96, 30);
  ctx.fillStyle = "#52994a";
  ctx.fillRect(x - 30, GROUND_Y - 162, 22, 12);
  ctx.fillRect(x + 6, GROUND_Y - 140, 24, 12);
  ctx.fillRect(x - 44, GROUND_Y - 124, 18, 10);
  ctx.fillStyle = "#2d5f29";
  ctx.fillRect(x - 40, GROUND_Y - 108, 80, 8);
  ctx.fillStyle = "#333";
  ctx.fillRect(x - 14, GROUND_Y - 3, 28, 3);
}
function drawMorris(x) {
  ctx.fillStyle = "#2a5a40";
  ctx.fillRect(x - 20, GROUND_Y - 10, 40, 10);
  ctx.fillRect(x - 17, GROUND_Y - 90, 34, 80);
  ctx.fillStyle = "#d8c9a0"; ctx.fillRect(x - 14, GROUND_Y - 82, 28, 56);
  ctx.fillStyle = "#c0392b"; ctx.fillRect(x - 14, GROUND_Y - 82, 28, 16);
  ctx.fillStyle = "#2c6aa0"; ctx.fillRect(x - 14, GROUND_Y - 62, 28, 14);
  ctx.fillStyle = "#2a5a40";
  ctx.fillRect(x - 20, GROUND_Y - 98, 40, 8);
  ctx.fillRect(x - 12, GROUND_Y - 108, 24, 10);
  ctx.fillRect(x - 4, GROUND_Y - 114, 8, 6);
}
function drawMetro(x) {
  ctx.fillStyle = "#2f6b4a";
  ctx.fillRect(x - 40, GROUND_Y - 110, 6, 110);
  ctx.fillRect(x + 34, GROUND_Y - 110, 6, 110);
  ctx.fillRect(x - 46, GROUND_Y - 134, 92, 26);
  ctx.fillStyle = "#f1e6a8";
  ctx.font = "bold 18px 'Courier New', monospace";
  ctx.textAlign = "center";
  ctx.fillText("MÉTRO", x, GROUND_Y - 114);
  ctx.fillStyle = "#ffcf5a";
  ctx.fillRect(x - 50, GROUND_Y - 142, 8, 8);
  ctx.fillRect(x + 42, GROUND_Y - 142, 8, 8);
}
// Poubelle en feu (décor)
function drawBin(x) {
  ctx.fillStyle = "rgba(255,120,0,0.16)"; ctx.fillRect(x - 40, GROUND_Y - 80, 80, 80);
  ctx.fillStyle = "#2f3a34"; ctx.fillRect(x - 13, GROUND_Y - 32, 26, 32);
  ctx.fillStyle = "#4a5a50"; ctx.fillRect(x - 15, GROUND_Y - 36, 30, 5);
  ctx.fillStyle = "#1c241f"; ctx.fillRect(x - 13, GROUND_Y - 20, 26, 3);
  drawFlames(x - 11, GROUND_Y - 34, 22, 30, x);
  drawSmoke(x, GROUND_Y - 44, 9);
}

function drawProps() {
  const x0 = cam - 120, x1 = cam + W + 120;
  const vis = x => x > x0 && x < x1;
  METRO.filter(vis).forEach(drawMetro);
  MORRIS.filter(vis).forEach(drawMorris);
  TREES.filter(vis).forEach(drawTree);
  LAMPS.filter(vis).forEach(drawLamp);
  BINS.filter(vis).forEach(drawBin);
  STREET_GAS.forEach(g => { if (vis(g.x)) drawCanister(g.x); });
}

function drawGround() {
  const x0v = Math.floor(cam) - 50, x1v = Math.ceil(cam) + W + 50;
  ctx.fillStyle = "#0c0c16";
  ctx.fillRect(x0v, GROUND_Y, x1v - x0v, H - GROUND_Y);
  for (const g of GROUND) {
    const a = Math.max(g.x0, x0v), b = Math.min(g.x1, x1v);
    if (b <= a) continue;
    ctx.fillStyle = "#8a8478"; ctx.fillRect(a, GROUND_Y, b - a, H - GROUND_Y);
    ctx.fillStyle = "#c9c3b5"; ctx.fillRect(a, GROUND_Y, b - a, 8);
    ctx.fillStyle = "#e8e2d4"; ctx.fillRect(a, GROUND_Y, b - a, 3);
    ctx.fillStyle = "#6c675d"; ctx.fillRect(a, GROUND_Y + 8, b - a, 3);
    ctx.fillStyle = "#6a655b";
    for (let j = 0; j < 4; j++) {
      const y = GROUND_Y + 11 + j * 20;
      ctx.fillRect(a, y + 17, b - a, 3);
      const off = (j % 2) * 20;
      for (let wx = Math.floor((a - off) / 40) * 40 + off; wx < b; wx += 40) {
        if (wx >= a) ctx.fillRect(wx, y, 2, 20);
      }
    }
  }
}

function drawPlatforms() {
  for (const p of PLATFORMS) {
    if (p.x > cam + W || p.x + p.w < cam) continue;
    for (let x = p.x; x < p.x + p.w; x += 40) {
      const odd = Math.floor(x / 40) % 2;
      ctx.fillStyle = "#b5532d"; ctx.fillRect(x, p.y, 40, 26);
      ctx.fillStyle = "#d98a5f"; ctx.fillRect(x, p.y, 40, 4);
      ctx.fillStyle = "#6b2f18";
      ctx.fillRect(x, p.y + 12, 40, 2);
      ctx.fillRect(x, p.y + 24, 40, 2);
      ctx.fillRect(x + (odd ? 10 : 30), p.y, 2, 12);
      ctx.fillRect(x + (odd ? 30 : 10), p.y + 14, 2, 10);
      ctx.fillRect(x + 39, p.y, 1, 26);
    }
  }
}

/* ----- Objets ramassables ----- */
function drawParpaing(x, y) {
  x = Math.round(x); y = Math.round(y);
  ctx.fillStyle = "#2a2a2e"; ctx.fillRect(x - 1, y - 1, 32, 22);
  ctx.fillStyle = "#a6a6a8"; ctx.fillRect(x, y, 30, 20);
  ctx.fillStyle = "#cfcfd2"; ctx.fillRect(x, y, 30, 4);
  ctx.fillStyle = "#7d7d80"; ctx.fillRect(x, y + 16, 30, 4);
  ctx.fillStyle = "#55555a"; ctx.fillRect(x + 6, y + 7, 6, 7); ctx.fillRect(x + 18, y + 7, 6, 7);
}
function drawCaillou(x, y) {
  x = Math.round(x); y = Math.round(y);
  ctx.fillStyle = "#22222a"; ctx.fillRect(x + 3, y, 12, 14); ctx.fillRect(x, y + 3, 18, 8);
  ctx.fillStyle = "#8d939b"; ctx.fillRect(x + 4, y + 1, 10, 12); ctx.fillRect(x + 1, y + 4, 16, 6);
  ctx.fillStyle = "#b4bac2"; ctx.fillRect(x + 5, y + 2, 6, 3);
  ctx.fillStyle = "#6a6f77"; ctx.fillRect(x + 4, y + 10, 12, 3);
}

/* =====================================================
   ÉTAT DU JEU
   ===================================================== */
let state = "title";   // title | play | win | lose
let tick = 0;
let playTime = 0;
let cam = 0;
let gasFx = 0;         // intensité de l'effet "gaz" à l'écran (0 à 1)
let player, boss, stones, pigeons, projectiles, grenades, gases, lbdShots, particles, floaters;

function addStone(list, x, y, type) {
  const pa = type === "parpaing";
  list.push({ x: x, y: y, type: type, w: pa ? 30 : 18, h: pa ? 20 : 14, got: false, seed: Math.random() * 6 });
}

function buildStones() {
  const list = [];
  const r = makeRng(42);
  PLATFORMS.forEach(p => {
    const n = Math.max(1, Math.floor(p.w / 80));
    for (let i = 0; i < n; i++) {
      const t = r() < 0.5 ? "parpaing" : "caillou";
      const w = t === "parpaing" ? 30 : 18, h = t === "parpaing" ? 20 : 14;
      addStone(list, p.x + (i + 0.5) * p.w / n - w / 2, p.y - h - 6, t);
    }
  });
  for (let x = 260; x < ARENA_X - 80; x += 170 + Math.floor(r() * 80)) {
    if (!hasGround(x - 20) || !hasGround(x + 60)) continue;
    const t = r() < 0.5 ? "parpaing" : "caillou";
    addStone(list, x, GROUND_Y - (t === "parpaing" ? 20 : 14) - 4, t);
  }
  return list;
}

function buildPigeons() {
  return [700, 1000, 1900, 2300, 3200, 3600, 4100, 4600, 5000].map((x, i) => ({
    x: x, y: GROUND_Y - 24, w: 30, h: 24,
    x0: x - 100, x1: x + 100, dir: i % 2 ? 1 : -1, speed: 0.9, alive: true
  }));
}

function makeBoss() {
  return {
    x: WORLD_W - 260, y: GROUND_Y - 126, w: 80, h: 126,
    hp: 100, maxHp: 100, dir: -1, state: "walk", timer: 0, vx: 0,
    active: false, dead: false, deadTimer: 0, flash: 0, intro: 0,
    throwCD: 120, refill: 150, chargeDir: -1,
    lbdCD: 100,     // délai avant le prochain tir de LBD
    muzzle: 0       // éclair de bouche du flashball
  };
}

function resetGame() {
  player = {
    x: 80, y: GROUND_Y - 46, w: 28, h: 46, vx: 0, vy: 0, dir: 1,
    onGround: false, coyote: 0, hp: 5, maxHp: 5, xp: 0, level: 1, ammo: 3,
    medkits: NB_TROUSSES,
    inv: 0, stun: 0, cd: 0, anim: 0, lastSafe: 80
  };
  stones = buildStones();
  pigeons = buildPigeons();
  boss = makeBoss();
  projectiles = []; grenades = []; gases = []; lbdShots = []; particles = []; floaters = [];
  cam = 0;
  gasFx = 0;
  playTime = 0;
}
function startGame() { resetGame(); state = "play"; }

/* ----- effets ----- */
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x: x, y: y, vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 5 - 1,
      life: 30 + Math.random() * 20, color: color, size: 3 + Math.floor(Math.random() * 3)
    });
  }
}
function floater(x, y, text, color) {
  floaters.push({ x: x, y: y, text: text, color: color || "#fff", life: 60 });
}
function updateFx() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += 0.25; p.x += p.vx; p.y += p.vy; p.life--;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.y -= 0.6; f.life--;
    if (f.life <= 0) floaters.splice(i, 1);
  }
}

/* ----- XP et niveaux ----- */
function addXp(n) {
  const p = player;
  p.xp += n;
  const nl = Math.floor(p.xp / XP_PAR_NIVEAU) + 1;
  if (nl > p.level) {
    p.level = nl;
    p.maxHp = Math.min(6, 3 + Math.floor((p.level - 1) / 2));
    p.hp = p.maxHp;
    floater(p.x + p.w / 2, p.y - 20, "NIVEAU " + p.level + " !", "#ffd23f");
    burst(p.x + p.w / 2, p.y + 10, "#ffd23f", 18);
    [520, 660, 820].forEach((f, i) => setTimeout(() => beep(f, 0.12, "square", 0.05), i * 90));
  }
}
function throwDamage() { return 4 + 3 * player.level; }

/* ----- Trousse de secours ----- */
function useMedkit() {
  const p = player;
  const cx = p.x + p.w / 2;
  if (p.medkits <= 0) {
    floater(cx, p.y - 10, "Plus de trousses !", "#ff8d96");
    return;
  }
  if (p.hp >= p.maxHp) {
    floater(cx, p.y - 10, "PV déjà pleins", "#9ad0ff");
    return;
  }
  p.medkits--;
  p.hp = Math.min(p.maxHp, p.hp + SOIN_TROUSSE);
  floater(cx, p.y - 14, "+" + SOIN_TROUSSE + " PV", "#7dffa0");
  burst(cx, p.y + 14, "#7dffa0", 12);
  [440, 560, 700].forEach((f, i) => setTimeout(() => beep(f, 0.1, "triangle", 0.05), i * 70));
}

function hurt(n, srcX) {
  const p = player;
  if (p.inv > 0 || state !== "play") return;
  p.hp -= n;
  p.inv = 100; p.stun = 14;
  p.vx = (p.x + p.w / 2 < srcX) ? -6 : 6;
  p.vy = -7; p.onGround = false;
  burst(p.x + p.w / 2, p.y + 20, "#e63946", 10);
  beep(160, 0.25, "sawtooth", 0.06, -90);
  if (p.hp <= 0) { p.hp = 0; state = "lose"; beep(100, 0.6, "sawtooth", 0.07, -60); }
}

function fall() {
  const p = player;
  p.hp--;
  beep(120, 0.4, "sawtooth", 0.06, -80);
  if (p.hp <= 0) { p.hp = 0; state = "lose"; return; }
  p.x = p.lastSafe; p.y = GROUND_Y - p.h - 1; p.vx = 0; p.vy = 0; p.inv = 120;
}

/* ----- Le joueur est-il dans un nuage de gaz ? ----- */
function playerInGas() {
  for (const g of gases) {
    if (rectHit(player, gasRect(g.x, Math.min(55, g.t * 1.2)))) return true;
  }
  for (const g of STREET_GAS) {
    const lv = streetGasLevel(g);
    if (lv > 0.3 && rectHit(player, gasRect(g.x, 60 * lv))) return true;
  }
  return false;
}

/* =====================================================
   MISE À JOUR
   ===================================================== */
function updatePlayer() {
  const p = player;
  const left = keys["arrowleft"] || keys["q"] || keys["a"];
  const right = keys["arrowright"] || keys["d"];
  const move = (right ? 1 : 0) - (left ? 1 : 0);

  // gaz lacrymogène : ralentit et fait tousser
  const inGas = playerInGas();
  gasFx += ((inGas ? 1 : 0) - gasFx) * 0.08;
  if (inGas && tick % 40 === 0) beep(130, 0.12, "sawtooth", 0.03, -30);
  const speed = inGas ? 2.6 : 4.2;

  if (p.stun > 0) { p.stun--; p.vx *= 0.9; }
  else { p.vx = move * speed; if (move !== 0) p.dir = move; }
  if (p.inv > 0) p.inv--;
  if (p.cd > 0) p.cd--;

  // saut (avec petit délai de grâce au bord des plateformes)
  if (p.onGround) p.coyote = 6; else if (p.coyote > 0) p.coyote--;
  const jp = press["arrowup"] || press["z"] || press["w"] || press[" "];
  if (jp && p.coyote > 0 && p.stun <= 0) {
    p.vy = -14; p.coyote = 0; p.onGround = false;
    beep(300, 0.15, "square", 0.04, 300);
  }
  const jh = keys["arrowup"] || keys["z"] || keys["w"] || keys[" "];
  if (!jh && p.vy < -4) p.vy *= 0.6;

  // lancer de pierre
  const tp = press["x"] || press["f"] || press["c"];
  if (tp && p.cd === 0) {
    if (p.ammo > 0) {
      p.ammo--; p.cd = 14;
      projectiles.push({
        x: p.x + p.w / 2 + p.dir * 14, y: p.y + 14,
        vx: p.dir * 10 + p.vx * 0.3, vy: -3, rot: 0, dmg: throwDamage()
      });
      beep(250, 0.08, "triangle", 0.05, -100);
    } else {
      p.cd = 20;
      floater(p.x + p.w / 2, p.y - 10, "Plus de pierres !", "#ff8d96");
    }
  }

  // trousse de secours (touche H ou E)
  if ((press["h"] || press["e"]) && p.stun <= 0) useMedkit();

  // physique
  p.vy = Math.min(p.vy + GRAVITY, 16);
  p.x += p.vx;
  const minX = boss.active ? ARENA_X + 4 : 0;
  p.x = Math.max(minX, Math.min(WORLD_W - p.w, p.x));

  const prevBottom = p.y + p.h;
  p.y += p.vy;
  const bottom = p.y + p.h;
  const cx = p.x + p.w / 2;
  p.onGround = false;

  if (p.vy >= 0 && hasGround(cx) && prevBottom <= GROUND_Y + 2 && bottom >= GROUND_Y) {
    p.y = GROUND_Y - p.h; p.vy = 0; p.onGround = true;
  }
  if (p.vy >= 0) {
    for (const pl of PLATFORMS) {
      if (p.x + p.w > pl.x && p.x < pl.x + pl.w && prevBottom <= pl.y + 2 && p.y + p.h >= pl.y) {
        p.y = pl.y - p.h; p.vy = 0; p.onGround = true;
      }
    }
  }

  if (p.onGround && hasGround(p.x - 30) && hasGround(p.x + p.w + 30)) p.lastSafe = p.x;
  if (p.onGround && Math.abs(p.vx) > 0.5) p.anim++; else if (Math.abs(p.vx) < 0.5) p.anim = 0;
  if (p.y > H + 60) fall();
}

function updateStones() {
  const p = player;
  for (const s of stones) {
    if (s.got) continue;
    if (rectHit(p, { x: s.x - 4, y: s.y - 6, w: s.w + 8, h: s.h + 12 })) {
      s.got = true;
      const gain = s.type === "parpaing" ? 10 : 5;
      // sac limité à MAX_AMMO pierres (l'XP est gagnée quand même)
      if (p.ammo < MAX_AMMO) p.ammo++;
      else floater(s.x + s.w / 2, s.y - 24, "Sac plein !", "#ff8d96");
      floater(s.x + s.w / 2, s.y - 6, "+" + gain + " XP", "#ffd23f");
      burst(s.x + s.w / 2, s.y + 6, "#cfd3da", 6);
      beep(700, 0.08, "square", 0.04);
      setTimeout(() => beep(1000, 0.1, "square", 0.04), 70);
      addXp(gain);
    }
  }
}

function updatePigeons() {
  const p = player;
  for (const pg of pigeons) {
    if (!pg.alive) continue;
    pg.x += pg.dir * pg.speed;
    if (pg.x < pg.x0) pg.dir = 1;
    if (pg.x > pg.x1) pg.dir = -1;
    if (rectHit(p, pg)) {
      if (p.vy > 0 && p.y + p.h < pg.y + pg.h * 0.7) {
        pg.alive = false;
        p.vy = -9;
        burst(pg.x + 15, pg.y + 10, "#aab4be", 10);
        floater(pg.x + 15, pg.y - 6, "+15 XP", "#ffd23f");
        beep(500, 0.1, "square", 0.05, 200);
        addXp(15);
      } else {
        hurt(1, pg.x + pg.w / 2);
      }
    }
  }
}

function hitBoss(dmg, pvx) {
  const b = boss;
  if (b.intro > 0 || b.dead) return;
  let mult = 1, label = "";
  const front = pvx * b.dir < 0;
  if (b.state === "tired") { mult = 2; label = " x2 !"; }
  else if (front && (b.state === "walk" || b.state === "windup")) { mult = 0.4; label = " (bouclier)"; }
  const real = Math.max(1, Math.round(dmg * mult));
  b.hp -= real; b.flash = 8;
  floater(b.x + b.w / 2, b.y - 10, "-" + real + label, mult > 1 ? "#ffd23f" : (mult < 1 ? "#9ad0ff" : "#fff"));
  burst(b.x + b.w / 2, b.y + 40, "#cfd3da", 6);
  beep(220, 0.12, "square", 0.06, -60);
  if (b.hp <= 0) {
    b.hp = 0; b.dead = true; b.deadTimer = 0;
    grenades.length = 0;
    lbdShots.length = 0;
    beep(300, 0.8, "sawtooth", 0.06, -250);
  }
}

/* ----- Gaz lacrymogène : grenade lancée en cloche ----- */
function throwGrenade(offset) {
  const b = boss, p = player;
  const bcx = b.x + b.w / 2, dx = p.x + p.w / 2 - bcx;
  const vx = dx / 53 + b.dir * (offset || 0) * 2.5;   // offset : 2e grenade qui tombe plus loin
  grenades.push({ x: bcx, y: b.y + 30, vx: Math.max(-8, Math.min(8, vx)), vy: -9 });
  beep(180, 0.15, "triangle", 0.05, 100);
}

/* ----- Tir de LBD (flashball) : balle en caoutchouc visée sur le joueur ----- */
function lbdMuzzle() {
  const b = boss;
  const hx = b.x + b.w / 2 + b.dir * 10;
  return { x: hx + b.dir * 52, y: b.y + 63 };
}
function shootLBD() {
  const b = boss, p = player;
  const m = lbdMuzzle();
  const dx = p.x + p.w / 2 - m.x, dy = p.y + p.h / 2 - m.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const speed = 9;
  lbdShots.push({ x: m.x, y: m.y, vx: dx / d * speed, vy: dy / d * speed, life: 150 });
  b.muzzle = 6;
  beep(90, 0.14, "square", 0.07, -40);
  beep(60, 0.1, "sawtooth", 0.05, -20);
}

function updateBoss() {
  const b = boss, p = player;
  if (!b.active) {
    if (p.x > ARENA_X + 120) { b.active = true; b.intro = 170; beep(120, 0.5, "sawtooth", 0.07, -30); }
    return;
  }
  if (b.flash > 0) b.flash--;
  if (b.muzzle > 0) b.muzzle--;
  if (b.dead) {
    b.deadTimer++;
    if (b.deadTimer % 6 === 0) {
      const cols = ["#ffd23f", "#e63946", "#7ec8f0", "#ffffff"];
      burst(b.x + Math.random() * b.w, b.y + Math.random() * b.h, cols[Math.floor(Math.random() * 4)], 8);
    }
    if (b.deadTimer > 170) state = "win";
    return;
  }
  if (b.intro > 0) { b.intro--; return; }

  const pcx = p.x + p.w / 2, bcx = b.x + b.w / 2, dx = pcx - bcx;
  const rage = b.hp < b.maxHp / 2;
  b.timer++;
  if (b.state !== "charge" && b.state !== "tired") b.dir = dx < 0 ? -1 : 1;

  if (b.state === "walk") {
    b.vx = Math.abs(dx) < 120 ? 0 : b.dir * (rage ? 2.2 : 1.5);

    // gaz lacrymogène
    b.throwCD--;
    if (b.throwCD <= 0) {
      throwGrenade(0);
      if (rage) throwGrenade(1);          // en rage : 2 grenades d'un coup
      b.throwCD = rage ? 110 : 170;
    }

    // tir de LBD
    b.lbdCD--;
    if (b.lbdCD <= 0) {
      shootLBD();
      b.lbdCD = rage ? 75 : 115;
    }

    if (b.timer > (rage ? 110 : 150)) { b.state = "windup"; b.timer = 0; b.vx = 0; }
  } else if (b.state === "windup") {
    b.vx = 0;
    if (b.timer > 45) { b.state = "charge"; b.timer = 0; b.chargeDir = b.dir; beep(90, 0.3, "sawtooth", 0.07, 40); }
  } else if (b.state === "charge") {
    b.dir = b.chargeDir;
    b.vx = b.chargeDir * (rage ? 8 : 6.5);
    if (b.timer > 55) { b.state = "tired"; b.timer = 0; b.vx = 0; }
  } else if (b.state === "tired") {
    b.vx = 0;
    if (b.timer > (rage ? 80 : 100)) { b.state = "walk"; b.timer = 0; }
  }

  b.x += b.vx;
  if (b.x < ARENA_X + 10) { b.x = ARENA_X + 10; if (b.state === "charge") { b.state = "tired"; b.timer = 0; } }
  if (b.x > WORLD_W - b.w - 10) { b.x = WORLD_W - b.w - 10; if (b.state === "charge") { b.state = "tired"; b.timer = 0; } }

  if (rectHit(p, b)) hurt(b.state === "charge" ? 2 : 1, b.x + b.w / 2);

  // des pavés réapparaissent dans l'arène
  b.refill--;
  if (b.refill <= 0) {
    const n = stones.filter(s => !s.got && s.x > ARENA_X).length;
    if (n < 6) {
      const t = Math.random() < 0.5 ? "parpaing" : "caillou";
      addStone(stones, ARENA_X + 80 + Math.random() * (W - 200), GROUND_Y - (t === "parpaing" ? 24 : 18), t);
    }
    b.refill = 180;
  }
}

function updateProjectiles() {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const pr = projectiles[i];
    pr.vy += 0.3; pr.x += pr.vx; pr.y += pr.vy; pr.rot += 0.35;
    const box = { x: pr.x - 8, y: pr.y - 8, w: 16, h: 16 };
    let remove = false;

    for (const pg of pigeons) {
      if (pg.alive && rectHit(box, pg)) {
        pg.alive = false; remove = true;
        burst(pg.x + 15, pg.y + 10, "#aab4be", 10);
        floater(pg.x + 15, pg.y - 6, "+10 XP", "#ffd23f");
        addXp(10);
        beep(500, 0.1, "square", 0.05, 200);
        break;
      }
    }
    if (!remove && boss.active && !boss.dead && rectHit(box, boss)) {
      hitBoss(pr.dmg, pr.vx); remove = true;
    }
    if (!remove && (pr.y > GROUND_Y - 6 && hasGround(pr.x))) { remove = true; burst(pr.x, GROUND_Y - 4, "#b0b4ba", 4); }
    if (!remove && (pr.y > H + 40 || pr.x < 0 || pr.x > WORLD_W)) remove = true;
    if (remove) projectiles.splice(i, 1);
  }

  // balles de LBD du boss
  for (let i = lbdShots.length - 1; i >= 0; i--) {
    const s = lbdShots[i];
    s.x += s.vx; s.y += s.vy; s.life--;
    if (rectHit(player, { x: s.x - 6, y: s.y - 6, w: 12, h: 12 })) {
      hurt(1, s.x);
      burst(s.x, s.y, "#ff9f1c", 6);
      lbdShots.splice(i, 1);
      continue;
    }
    if (s.life <= 0 || s.y >= GROUND_Y - 4 || s.y < -20 || s.x < ARENA_X - 40 || s.x > WORLD_W + 40) {
      if (s.y >= GROUND_Y - 4) burst(s.x, GROUND_Y - 4, "#ff9f1c", 4);
      lbdShots.splice(i, 1);
    }
  }

  // grenades lacrymogènes du boss
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    g.vy += 0.4; g.x += g.vx; g.y += g.vy;
    if (rectHit(player, { x: g.x - 6, y: g.y - 8, w: 12, h: 16 })) {
      hurt(1, g.x); grenades.splice(i, 1); continue;
    }
    if (g.y >= GROUND_Y - 8) {
      gases.push({ x: g.x, t: 0, life: 200 });
      grenades.splice(i, 1);
      beep(140, 0.3, "sawtooth", 0.04, -40);
    }
  }

  // nuages laissés par les grenades
  for (let i = gases.length - 1; i >= 0; i--) {
    const g = gases[i];
    g.t++; g.life--;
    if (rectHit(player, gasRect(g.x, Math.min(55, g.t * 1.2)))) hurt(1, g.x);
    if (g.life <= 0) gases.splice(i, 1);
  }
}

// Gaz lacrymogène présent dans la rue : blesse quand le nuage est dense
function updateStreetGas() {
  for (const g of STREET_GAS) {
    const lv = streetGasLevel(g);
    if (lv > 0.45 && rectHit(player, gasRect(g.x, 60 * lv))) hurt(1, g.x);
  }
}

function updateCamera() {
  const target = boss.active ? ARENA_X : Math.max(0, Math.min(ARENA_X, player.x - W * 0.4));
  cam += (target - cam) * 0.1;
  if (Math.abs(target - cam) < 0.3) cam = target;
}

function update() {
  tick++;
  if (state === "title") {
    if (press["enter"]) startGame();
    clearPress();
    return;
  }
  if (state === "win" || state === "lose") {
    updateFx();
    if (press["enter"]) startGame();
    clearPress();
    return;
  }
  playTime++;
  updatePlayer();
  updatePigeons();
  updateStones();
  updateBoss();
  updateProjectiles();
  updateStreetGas();
  updateFx();
  updateCamera();
  clearPress();
}

/* =====================================================
   DESSIN
   ===================================================== */
function text(str, x, y, size, color, align) {
  ctx.font = "bold " + size + "px 'Courier New', monospace";
  ctx.textAlign = align || "left";
  ctx.fillStyle = "#000";
  ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color || "#fff";
  ctx.fillText(str, x, y);
}

function drawPlayer() {
  const p = player;
  if (p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0) return;
  let frame = PLAYER_FRAMES.a;
  if (!p.onGround) frame = PLAYER_FRAMES.c;
  else if (Math.abs(p.vx) > 0.5) frame = (Math.floor(p.anim / 7) % 2 === 0) ? PLAYER_FRAMES.a : PLAYER_FRAMES.b;
  drawSprite(frame, PAL_PLAYER, p.x - 4, p.y - 2, 3, p.dir < 0);
}

function drawPigeons() {
  for (const pg of pigeons) {
    if (!pg.alive || pg.x > cam + W + 40 || pg.x + 30 < cam - 40) continue;
    const bob = (tick % 20 < 10) ? 0 : -1;
    drawSprite(SPR_PIGEON, PAL_PIGEON, pg.x, pg.y + bob, 3, pg.dir < 0);
  }
}

function drawBoss() {
  const b = boss;
  if (!b.active && b.x > cam + W + 200) return;
  ctx.save();
  if (b.dead) ctx.globalAlpha = Math.max(0, 1 - b.deadTimer / 170);

  const shake = b.state === "windup" ? (tick % 4 < 2 ? -3 : 3) : 0;
  const bob = (b.state === "walk" && b.vx !== 0) || b.state === "charge" ? Math.round(Math.sin(tick / 5) * 2) : 0;
  const flash = b.flash > 0 && b.flash % 2 === 0;
  drawSprite(SPR_BOSS, flash ? PAL_WHITE : PAL_BOSS, b.x - 2 + shake, b.y + bob, 6, false);

  const d = b.dir;
  const raised = b.state === "windup" || b.state === "charge";

  // bouclier transparent "CRS"
  const sx = d > 0 ? b.x + b.w - 6 : b.x - 30;
  ctx.fillStyle = "rgba(140,200,255,0.55)"; ctx.fillRect(sx + shake, b.y + 22, 36, 94);
  ctx.strokeStyle = "#d6efff"; ctx.lineWidth = 3; ctx.strokeRect(sx + shake, b.y + 22, 36, 94);
  ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(sx + 6 + shake, b.y + 40); ctx.lineTo(sx + 26 + shake, b.y + 28); ctx.stroke();
  ctx.font = "bold 14px 'Courier New', monospace"; ctx.textAlign = "center";
  ctx.fillStyle = "#fff"; ctx.fillText("CRS", sx + 18 + shake, b.y + 74);

  if (raised) {
    // matraque levée pendant la charge
    const bx = d > 0 ? b.x + 12 : b.x + b.w - 12;
    const by = b.y + 62;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111"; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(bx + shake, by);
    ctx.lineTo(bx - d * 10 + shake, by - 48); ctx.stroke();
    ctx.strokeStyle = "#e8e8e8"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(bx + shake, by - 8);
    ctx.lineTo(bx - d * 4 + shake, by - 22); ctx.stroke();
  } else {
    // LBD / flashball en mains
    const hx = b.x + b.w / 2 + d * 10 + shake;
    const hy = b.y + 66 + bob;
    const fx = (a, w) => Math.round(d > 0 ? hx + a : hx - a - w);
    ctx.fillStyle = "#2b2b33"; ctx.fillRect(fx(-10, 40), hy - 8, 40, 12);   // corps
    ctx.fillStyle = "#111";    ctx.fillRect(fx(30, 18), hy - 6, 18, 7);     // canon
    ctx.fillStyle = "#ff9f1c"; ctx.fillRect(fx(44, 4), hy - 6, 4, 7);       // bouche orange
    ctx.fillStyle = "#1a1a1f"; ctx.fillRect(fx(-2, 8), hy + 4, 8, 16);      // poignée
    ctx.fillStyle = "#555";    ctx.fillRect(fx(6, 12), hy - 12, 12, 4);     // viseur
    if (b.muzzle > 0) {                                                      // éclair de tir
      ctx.fillStyle = "#ffe066"; ctx.fillRect(fx(48, 14), hy - 9, 14, 12);
      ctx.fillStyle = "#fff";    ctx.fillRect(fx(50, 6), hy - 6, 6, 6);
    }
    // voyant rouge juste avant le tir
    if (b.state === "walk" && b.lbdCD <= 25 && tick % 6 < 3) {
      ctx.fillStyle = "#ff3030"; ctx.fillRect(fx(48, 6), hy - 14, 6, 6);
    }
  }

  ctx.globalAlpha = 1;
  ctx.restore();

  if (!b.dead) {
    if (b.state === "windup") text("!", b.x + b.w / 2, b.y - 10, 34, "#ff4d4d", "center");
    if (b.state === "tired") {
      for (let i = 0; i < 3; i++) {
        const a = tick / 8 + i * 2.1;
        ctx.fillStyle = "#ffd23f";
        ctx.fillRect(Math.round(b.x + b.w / 2 + Math.cos(a) * 28 - 3), Math.round(b.y - 12 + Math.sin(a) * 8), 7, 7);
      }
      text("ESSOUFFLÉ", b.x + b.w / 2, b.y - 30, 14, "#ffd23f", "center");
    }
  }

  // barricade qui ferme l'arène
  if (b.active) {
    ctx.fillStyle = "#e8e8e8"; ctx.fillRect(ARENA_X - 6, GROUND_Y - 70, 14, 70);
    ctx.fillStyle = "#2b6cb0";
    for (let y = GROUND_Y - 70; y < GROUND_Y; y += 20) ctx.fillRect(ARENA_X - 6, y, 14, 10);
  }
}

function drawEntitiesFx() {
  for (const g of grenades) {
    ctx.fillStyle = "#3a3f4a"; ctx.fillRect(Math.round(g.x - 5), Math.round(g.y - 8), 10, 16);
    ctx.fillStyle = "#9aa3b0"; ctx.fillRect(Math.round(g.x - 5), Math.round(g.y - 8), 10, 3);
    ctx.fillStyle = "rgba(200,200,200,0.5)"; ctx.fillRect(Math.round(g.x - g.vx * 2 - 3), Math.round(g.y - g.vy * 1.5), 6, 6);
  }
  // nuages des grenades du boss
  for (const g of gases) {
    drawGasCloud(g.x, Math.min(55, g.t * 1.2), Math.min(1, g.life / 40) * 0.38);
  }
  // gaz lacrymogène dans la rue
  for (const g of STREET_GAS) {
    if (g.x < cam - 100 || g.x > cam + W + 100) continue;
    const lv = streetGasLevel(g);
    if (lv > 0) drawGasCloud(g.x, 60 * lv, 0.42 * Math.min(1, lv * 1.5));
  }
  // balles de LBD
  for (const s of lbdShots) {
    ctx.fillStyle = "rgba(255,159,28,0.35)";
    ctx.fillRect(Math.round(s.x - s.vx * 1.6 - 3), Math.round(s.y - s.vy * 1.6 - 3), 7, 7);
    ctx.fillStyle = "#111"; ctx.fillRect(Math.round(s.x - 6), Math.round(s.y - 6), 12, 12);
    ctx.fillStyle = "#ff9f1c"; ctx.fillRect(Math.round(s.x - 4), Math.round(s.y - 4), 8, 8);
    ctx.fillStyle = "#ffd08a"; ctx.fillRect(Math.round(s.x - 3), Math.round(s.y - 3), 3, 3);
  }
  for (const pr of projectiles) {
    ctx.save();
    ctx.translate(Math.round(pr.x), Math.round(pr.y));
    ctx.rotate(pr.rot);
    ctx.fillStyle = "#22222a"; ctx.fillRect(-8, -8, 16, 16);
    ctx.fillStyle = "#9aa0a8"; ctx.fillRect(-6, -6, 12, 12);
    ctx.fillStyle = "#c4cad2"; ctx.fillRect(-5, -5, 5, 4);
    ctx.restore();
  }
  for (const p of particles) {
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
  }
  for (const f of floaters) text(f.text, Math.round(f.x), Math.round(f.y), 16, f.color, "center");
}

function drawStones() {
  for (const s of stones) {
    if (s.got || s.x > cam + W + 40 || s.x + s.w < cam - 40) continue;
    const by = Math.round(Math.sin(tick / 20 + s.seed) * 3);
    if (s.type === "parpaing") drawParpaing(s.x, s.y + by); else drawCaillou(s.x, s.y + by);
    if ((tick + Math.floor(s.seed * 10)) % 90 < 6) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(Math.round(s.x + s.w - 6), Math.round(s.y + by - 2), 3, 3);
    }
  }
}

function drawHUD() {
  const p = player;

  // brouillard de gaz sur tout l'écran quand on est dedans
  if (gasFx > 0.02) {
    ctx.fillStyle = "rgba(160,190,130," + (0.3 * gasFx).toFixed(3) + ")";
    ctx.fillRect(0, 0, W, H);
  }

  // trousses de secours : tout en haut, au-dessus de la barre de vie
  for (let i = 0; i < NB_TROUSSES; i++) drawMedkit(16 + i * 36, 14, i < p.medkits);
  text("H = soin (+" + SOIN_TROUSSE + " PV)", 16 + NB_TROUSSES * 36 + 4, 32, 13, "#9fe8b0");

  // cœurs
  for (let i = 0; i < p.maxHp; i++) {
    const full = i < p.hp;
    drawSprite(HEART, { X: full ? "#e63946" : "#3a3a4a", H: full ? "#ff8d96" : "#3a3a4a" }, 16 + i * 30, 46, 3);
  }

  // niveau et XP
  text("NIV. " + p.level, 16, 92, 16, "#fff");
  text("XP " + p.xp, 110, 92, 16, "#ffd23f");
  ctx.fillStyle = "#111"; ctx.fillRect(14, 100, 204, 14);
  ctx.fillStyle = "#ffd23f"; ctx.fillRect(16, 102, Math.round(200 * ((p.xp % XP_PAR_NIVEAU) / XP_PAR_NIVEAU)), 10);
  text("Dégâts : " + throwDamage(), 16, 136, 14, "#ddd");

  // sac de pierres (jusqu'à 20)
  const full = p.ammo >= MAX_AMMO;
  drawParpaing(W - 178, 16);
  text("x " + p.ammo + "/" + MAX_AMMO, W - 138, 34, 20, full ? "#ff8d96" : "#fff");
  ctx.fillStyle = "#111"; ctx.fillRect(W - 180, 46, 164, 12);
  ctx.fillStyle = full ? "#e63946" : "#cfd3da";
  ctx.fillRect(W - 178, 48, Math.round(160 * p.ammo / MAX_AMMO), 8);
  if (full) text("SAC PLEIN", W - 16, 78, 14, "#ff8d96", "right");

  // message de toux
  if (gasFx > 0.5 && state === "play") {
    text("Gaz lacrymogène ! Tu tousses et tu ralentis...", W / 2, H - 56, 16, "#e8f5d0", "center");
  }

  if (boss.active && !boss.dead) {
    text("CRS ANTI-ÉMEUTE", W / 2, 30, 16, "#fff", "center");
    ctx.fillStyle = "#111"; ctx.fillRect(W / 2 - 202, 38, 404, 18);
    ctx.fillStyle = "#c0392b"; ctx.fillRect(W / 2 - 200, 40, Math.round(400 * boss.hp / boss.maxHp), 14);
  }

  if (playTime < 420 && state === "play") {
    text("Ramasse parpaings et cailloux : XP + munitions !", W / 2, H - 24, 16, "#fff", "center");
  }
  if (boss.active && boss.intro > 0) {
    ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(0, 190, W, 160);
    text("! BOSS !", W / 2, 250, 48, "#ff4d4d", "center");
    text("Le CRS géant bloque la rue", W / 2, 284, 20, "#fff", "center");
    text("Attention : gaz lacrymo et tirs de LBD !", W / 2, 312, 18, "#ffb347", "center");
    text("Frappe-le quand il est essoufflé : dégâts x2 !", W / 2, 336, 16, "#ffd23f", "center");
  }
}

function drawOverlay() {
  if (state === "title") {
    ctx.fillStyle = "rgba(10,12,30,0.78)"; ctx.fillRect(0, 0, W, H);
    text("PAVÉS DE PARIS", W / 2, 120, 58, "#ffd23f", "center");
    text("Jeu de plateforme en pixel art", W / 2, 154, 20, "#ddd", "center");
    drawSprite(PLAYER_FRAMES.a, PAL_PLAYER, W / 2 - 36, 176, 6, false);
    text("← → / Q D : bouger   |   ↑ / Z / ESPACE : sauter   |   X / F : lancer une pierre", W / 2, 322, 15, "#fff", "center");
    text("H / E : utiliser une trousse de secours (3 au total, +2 PV chacune)", W / 2, 346, 15, "#9fe8b0", "center");
    text("Ramasse des parpaings et des cailloux : XP + munitions (sac de 20 pierres max).", W / 2, 376, 15, "#cfd3da", "center");
    text("Plus ton niveau est haut, plus tes lancers font mal au boss final !", W / 2, 400, 15, "#cfd3da", "center");
    text("Saute sur les pigeons pour gagner de l'XP.", W / 2, 424, 15, "#cfd3da", "center");
    text("Le gaz lacrymogène ralentit et blesse : saute par-dessus les nuages !", W / 2, 448, 15, "#d9f0b0", "center");
    if (Math.floor(tick / 30) % 2 === 0) text("Appuie sur ENTRÉE (ou touche l'écran)", W / 2, 504, 22, "#ffd23f", "center");
  } else if (state === "win") {
    ctx.fillStyle = "rgba(10,30,20,0.72)"; ctx.fillRect(0, 0, W, H);
    text("VICTOIRE !", W / 2, 220, 64, "#ffd23f", "center");
    text("Le CRS géant est vaincu, la rue est libre.", W / 2, 268, 20, "#fff", "center");
    text("Niveau final : " + player.level + "   XP : " + player.xp, W / 2, 304, 20, "#cfd3da", "center");
    if (Math.floor(tick / 30) % 2 === 0) text("ENTRÉE pour rejouer", W / 2, 370, 22, "#ffd23f", "center");
  } else if (state === "lose") {
    ctx.fillStyle = "rgba(40,8,8,0.75)"; ctx.fillRect(0, 0, W, H);
    text("GAME OVER", W / 2, 230, 64, "#ff4d4d", "center");
    text("Ramasse plus de pierres pour monter de niveau !", W / 2, 278, 18, "#fff", "center");
    if (Math.floor(tick / 30) % 2 === 0) text("ENTRÉE pour réessayer", W / 2, 350, 22, "#ffd23f", "center");
  }
}

function draw() {
  drawBackground();
  ctx.save();
  ctx.translate(-Math.round(cam), 0);
  drawProps();
  drawGround();
  drawPlatforms();
  drawStones();
  drawPigeons();
  drawBoss();
  drawPlayer();
  drawEntitiesFx();
  ctx.restore();
  drawHUD();
  drawOverlay();
}

/* =====================================================
   BOUCLE PRINCIPALE (60 mises à jour par seconde)
   ===================================================== */
resetGame();
let last = performance.now();
let acc = 0;
const STEP = 1000 / 60;

function loop(t) {
  acc += Math.min(t - last, 100);
  last = t;
  while (acc >= STEP) { update(); acc -= STEP; }
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);