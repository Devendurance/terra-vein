// TERRAVEIN procedural pixel art (Pixelcore method): every texture is drawn
// in code onto canvases — albedo only, whole ramp steps, 2px clusters,
// no painted light (lighting is computed in the tile shader tint).
import * as THREE from 'three';
import { TILE } from './world.js';

function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const CELL = 16, COLS = 16;
export const ATLAS_COLS = COLS;
// tile -> [cell indices] variants
export const TILE_CELLS = {
  [TILE.DIRT]: [0, 1, 2], [TILE.GRASS]: [3], [TILE.STONE]: [4, 5], [TILE.DEEP]: [6, 7],
  [TILE.SAND]: [8, 9], [TILE.LOG]: [10], [TILE.PLANK]: [11, 12], [TILE.LEAF]: [13],
  [TILE.COPPER]: [14], [TILE.EMBER]: [15], [TILE.BRICK]: [16, 17], [TILE.BENCH]: [18],
  [TILE.WATER]: [19], [TILE.LAVA]: [20],
};
export const CRACK_CELLS = [32, 33, 34]; // mining cracks overlay

function speckle(g, rnd, colors, n, base) {
  g.fillStyle = base; g.fillRect(0, 0, CELL, CELL);
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(rnd() * colors.length)];
    g.fillRect(Math.floor(rnd() * 15), Math.floor(rnd() * 15), 2, 2);
  }
  // top highlight + bottom shade (albedo relief, NOT scene light)
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, 0, 16, 2);
  g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, 14, 16, 2);
}

export function makeAtlasTexture() {
  const c = document.createElement('canvas'); c.width = COLS * CELL; c.height = COLS * CELL;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const rnd = rng32(1337);
  const cell = (i, fn) => { const x = (i % COLS) * CELL, y = Math.floor(i / COLS) * CELL; g.save(); g.translate(x, y); fn(g); g.restore(); };

  // dirt ×3
  for (const i of [0, 1, 2]) cell(i, gg => speckle(gg, rnd, ['#6b4a2b', '#7d5a36', '#59391f', '#8a6844'], 26, '#6f4e2e'));
  // grass top over dirt
  cell(3, gg => {
    speckle(gg, rnd, ['#6b4a2b', '#7d5a36', '#59391f'], 12, '#6f4e2e');
    gg.fillStyle = '#54913f'; gg.fillRect(0, 0, 16, 5);
    gg.fillStyle = '#6cb45c';
    for (let x = 0; x < 16; x += 2) if (rnd() < 0.7) gg.fillRect(x, 5 + Math.floor(rnd() * 3), 2, 2);
    gg.fillStyle = '#40702f'; gg.fillRect(0, 3, 16, 2);
    gg.fillStyle = '#86c06a'; gg.fillRect(0, 0, 16, 1);
  });
  // stone ×2 (coursed blocks)
  for (const i of [4, 5]) cell(i, gg => {
    speckle(gg, rnd, ['#767c8a', '#8a909e', '#626876'], 16, '#7d838f');
    gg.fillStyle = '#565d6b'; gg.fillRect(0, 7, 16, 1); gg.fillRect(0, 15, 16, 1);
    const off = i === 4 ? 4 : 11;
    gg.fillRect(off, 0, 1, 7); gg.fillRect((off + 8) % 16, 8, 1, 7);
    gg.fillStyle = 'rgba(255,255,255,0.10)'; gg.fillRect(0, 0, 16, 1);
  });
  // deepstone ×2 (darker, violet)
  for (const i of [6, 7]) cell(i, gg => {
    speckle(gg, rnd, ['#4c4258', '#5d5169', '#3e3549'], 18, '#50465e');
    gg.fillStyle = '#332b3f'; gg.fillRect(0, 7, 16, 1); gg.fillRect(0, 15, 16, 1);
    gg.fillRect(i === 6 ? 9 : 3, 0, 1, 7); gg.fillRect(i === 6 ? 2 : 12, 8, 1, 7);
  });
  // sand ×2
  for (const i of [8, 9]) cell(i, gg => {
    speckle(gg, rnd, ['#e5cf9a', '#d9bd7f', '#f0dcab'], 22, '#e0c78e');
    gg.fillStyle = 'rgba(120,90,40,0.20)'; gg.fillRect(0, 14, 16, 2);
  });
  // log side (bark)
  cell(10, gg => {
    gg.fillStyle = '#7a5636'; gg.fillRect(0, 0, 16, 16);
    for (let x = 0; x < 16; x += 4) { gg.fillStyle = '#5f4128'; gg.fillRect(x, 0, 2, 16); gg.fillStyle = '#94744c'; gg.fillRect(x + 2, 0, 1, 16); }
    gg.fillStyle = 'rgba(255,255,255,0.10)'; gg.fillRect(0, 0, 16, 2);
  });
  // planks ×2
  for (const i of [11, 12]) cell(i, gg => {
    speckle(gg, rnd, ['#a67c4e', '#b98c5a'], 10, '#ad814f');
    gg.fillStyle = '#7d5a33'; gg.fillRect(0, 4, 16, 1); gg.fillRect(0, 9, 16, 1); gg.fillRect(0, 14, 16, 2);
    gg.fillRect(i === 11 ? 8 : 4, 0, 1, 4); gg.fillRect(i === 11 ? 3 : 12, 10, 1, 4);
    gg.fillStyle = '#2b1c0e'; gg.fillRect(2, 2, 1, 1); gg.fillRect(13, 12, 1, 1);
  });
  // leaves
  cell(13, gg => {
    gg.fillStyle = '#2e6b34'; gg.fillRect(0, 0, 16, 16);
    const cs = ['#3f9148', '#57b75e', '#265c2b', '#71cc74'];
    for (let i = 0; i < 30; i++) { gg.fillStyle = cs[Math.floor(rnd() * cs.length)]; gg.fillRect(Math.floor(rnd() * 15), Math.floor(rnd() * 15), 2, 2); }
    gg.fillStyle = 'rgba(120,230,120,0.20)';
    for (let i = 0; i < 6; i++) gg.fillRect(Math.floor(rnd() * 14), Math.floor(rnd() * 4), 2, 1);
  });
  // copper ore in stone
  cell(14, gg => {
    speckle(gg, rnd, ['#767c8a', '#8a909e'], 12, '#7d838f');
    gg.fillStyle = '#565d6b'; gg.fillRect(0, 7, 16, 1); gg.fillRect(0, 15, 16, 1);
    const nug = (x, y) => { gg.fillStyle = '#e07b3f'; gg.fillRect(x, y, 4, 3); gg.fillStyle = '#ffb35c'; gg.fillRect(x + 1, y, 2, 1); gg.fillStyle = '#9a4a1c'; gg.fillRect(x, y + 2, 4, 1); };
    nug(2, 3); nug(9, 9); nug(12, 2);
  });
  // ember ore in deepstone (glowing crystal shards — emissive in albedo)
  cell(15, gg => {
    speckle(gg, rnd, ['#4c4258', '#5d5169'], 12, '#50465e');
    gg.fillStyle = '#332b3f'; gg.fillRect(0, 7, 16, 1); gg.fillRect(0, 15, 16, 1);
    const shard = (x, y, h) => { gg.fillStyle = '#22b8d8'; gg.fillRect(x, y, 2, h); gg.fillStyle = '#a5f3fc'; gg.fillRect(x, y, 1, Math.max(1, h - 2)); gg.fillStyle = '#0e7490'; gg.fillRect(x + 1, y + h - 2, 1, 2); };
    shard(3, 4, 7); shard(8, 8, 6); shard(12, 3, 8); shard(6, 12, 4);
  });
  // ember brick ×2
  for (const i of [16, 17]) cell(i, gg => {
    gg.fillStyle = '#5a3b47'; gg.fillRect(0, 0, 16, 16);
    gg.fillStyle = '#6e4856'; gg.fillRect(0, 0, 16, 7); gg.fillRect(0, 8, 16, 7);
    gg.fillStyle = '#3c2630'; gg.fillRect(0, 7, 16, 1); gg.fillRect(0, 15, 16, 1);
    gg.fillRect(i === 16 ? 8 : 4, 0, 1, 7); gg.fillRect(i === 16 ? 4 : 12, 8, 1, 7);
    gg.fillStyle = 'rgba(255,180,100,0.55)'; gg.fillRect(1, 1, 3, 1); gg.fillRect(10, 9, 3, 1);
  });
  // workbench
  cell(18, gg => {
    gg.fillStyle = '#8a6844'; gg.fillRect(0, 0, 16, 16);
    gg.fillStyle = '#a67c4e'; gg.fillRect(0, 0, 16, 6);
    gg.fillStyle = '#7d5a33'; gg.fillRect(0, 6, 16, 2);
    gg.fillStyle = '#5f4128'; gg.fillRect(2, 8, 3, 8); gg.fillRect(11, 8, 3, 8);
    gg.fillStyle = '#d8b98a'; gg.fillRect(3, 2, 5, 3); // tool block on top
    gg.fillStyle = '#8a97a8'; gg.fillRect(10, 2, 4, 3); // blade
    gg.fillStyle = 'rgba(255,255,255,0.12)'; gg.fillRect(0, 0, 16, 1);
  });
  // water (top bright line, wavy)
  cell(19, gg => {
    gg.fillStyle = 'rgba(38,110,200,0.78)'; gg.fillRect(0, 0, 16, 16);
    gg.fillStyle = 'rgba(120,200,255,0.85)';
    for (let x = 0; x < 16; x += 4) gg.fillRect(x + (rnd() < 0.5 ? 0 : 1), 2 + Math.floor(rnd() * 3), 3, 1);
    gg.fillStyle = 'rgba(20,70,150,0.5)';
    for (let i = 0; i < 5; i++) gg.fillRect(Math.floor(rnd() * 13), 8 + Math.floor(rnd() * 6), 3, 1);
  });
  // lava
  cell(20, gg => {
    gg.fillStyle = '#e64a12'; gg.fillRect(0, 0, 16, 16);
    gg.fillStyle = '#ff8a2a'; for (let i = 0; i < 7; i++) gg.fillRect(Math.floor(rnd() * 13), Math.floor(rnd() * 14), 3, 2);
    gg.fillStyle = '#ffc95e'; for (let i = 0; i < 5; i++) gg.fillRect(Math.floor(rnd() * 14), Math.floor(rnd() * 14), 2, 1);
    gg.fillStyle = '#8f2405'; for (let i = 0; i < 6; i++) gg.fillRect(Math.floor(rnd() * 14), Math.floor(rnd() * 14), 2, 2);
    gg.fillStyle = 'rgba(255,230,160,0.5)'; gg.fillRect(0, 0, 16, 1);
  });
  // backwall (cell 24) — dim carved stone for underground rooms
  cell(24, gg => {
    gg.fillStyle = '#3a3348'; gg.fillRect(0, 0, 16, 16);
    gg.fillStyle = '#443c56';
    for (let i = 0; i < 8; i++) gg.fillRect(Math.floor(rnd() * 14), Math.floor(rnd() * 14), 2, 2);
    gg.fillStyle = '#2c2638'; gg.fillRect(0, 7, 16, 1); gg.fillRect(0, 15, 16, 1); gg.fillRect(8, 0, 1, 7); gg.fillRect(4, 8, 1, 7);
  });
  cell(25, gg => { // wooden backwall
    gg.fillStyle = '#5d4630'; gg.fillRect(0, 0, 16, 16);
    gg.fillStyle = '#6e563c'; for (let i = 0; i < 6; i++) gg.fillRect(Math.floor(rnd() * 14), Math.floor(rnd() * 15), 2, 1);
    gg.fillStyle = '#42311f'; gg.fillRect(0, 5, 16, 1); gg.fillRect(0, 11, 16, 1);
  });
  // cracks 32..34 (transparent overlay)
  const crack = (i, n) => cell(32 + i, gg => {
    gg.clearRect(0, 0, 16, 16); gg.fillStyle = 'rgba(10,6,4,0.85)';
    const lines = [[8, 8, 3, 1], [8, 8, 0, 3], [8, 8, -3, 2], [8, 8, 2, -3], [8, 8, -2, -2], [8, 8, 4, 3], [8, 8, -4, 4]];
    for (let k = 0; k < n; k++) { const [x0, y0, dx, dy] = lines[k]; for (let s = 0; s <= 1; s++) gg.fillRect(x0 + dx * s, y0 + dy * s, 1, 1); gg.fillRect(x0 + dx, y0 + dy, 1, 1); }
  });
  crack(0, 2); crack(1, 4); crack(2, 7);

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---- character sheets -------------------------------------------------------
function px(g, x, y, w, h, col) { g.fillStyle = col; g.fillRect(x, y, w, h); }

function sheetTexture(draw, cols, rows, cw, ch) {
  const c = document.createElement('canvas'); c.width = cols * cw; c.height = rows * ch;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
    g.save(); g.translate(col * cw, r * ch); draw(g, col, r); g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeSprites() {
  // Player 16x24 per frame × 6 cells (0 idle,1 runA,2 runB,3 jump,4 hurt,5 unused), 2x scale drawing
  const player = sheetTexture((g, f) => {
    const legA = f === 1 ? 1 : f === 2 ? -1 : 0;
    // boots + legs
    px(g, 3, 17 + Math.max(0, legA), 4, 6, '#5d3b1e'); px(g, 9, 17 + Math.max(0, -legA), 4, 6, '#5d3b1e');
    px(g, 3, 22 + Math.max(0, legA) * 0, 5, 2, '#3a2412'); if (f !== 2) px(g, 3, 22, 5, 2, '#3a2412');
    if (f === 2) px(g, 9, 22, 5, 2, '#3a2412');
    // tunic (teal) + belt
    px(g, 2, 9, 12, 8, '#1f7a6d'); px(g, 2, 9, 12, 2, '#2a9a88'); px(g, 2, 15, 12, 2, '#c98a3d');
    px(g, 7, 15, 2, 2, '#ffe9b0');
    // arms (skin) — swing arm drawn by held tool; rear arm down
    px(g, 1, 10, 3, 5, '#e8b08a'); px(g, 12, 10, 3, 5, '#e8b08a');
    // head
    px(g, 3, 1, 10, 8, '#f0c49c');
    px(g, 3, 0, 10, 3, '#6b4423'); px(g, 3, 3, 3, 3, '#6b4423'); // hair top+side
    px(g, 9, 4, 2, 2, '#20242c'); px(g, 5, 4, 2, 2, '#20242c'); // eyes
    if (f === 4) { px(g, 9, 4, 2, 2, '#ff4040'); px(g, 5, 4, 2, 2, '#ff4040'); }
    px(g, 6, 7, 4, 1, '#b97a52'); // mouth
    px(g, 12, 2, 2, 5, '#c0392b'); // scarf tail
  }, 6, 1, 16, 24);

  const slimeG = sheetTexture((g, f) => {
    const sq = f === 1 ? 2 : 0;
    px(g, 1, 4 + sq, 14, 10 - sq, 'rgba(74,222,128,0.88)');
    px(g, 1, 4 + sq, 14, 2, 'rgba(180,255,200,0.9)');
    px(g, 3, 8 + sq, 2, 3, '#14532d'); px(g, 11, 8 + sq, 2, 3, '#14532d');
    px(g, 6, 10 + sq, 4, 1, '#14532d');
    px(g, 4, 6 + sq, 3, 2, 'rgba(255,255,255,0.75)');
  }, 2, 1, 16, 16);
  const slimeB = sheetTexture((g, f) => {
    const sq = f === 1 ? 2 : 0;
    px(g, 1, 4 + sq, 14, 10 - sq, 'rgba(56,150,248,0.88)');
    px(g, 1, 4 + sq, 14, 2, 'rgba(170,220,255,0.9)');
    px(g, 3, 8 + sq, 2, 3, '#0b2a52'); px(g, 11, 8 + sq, 2, 3, '#0b2a52');
    px(g, 6, 10 + sq, 4, 1, '#0b2a52');
    px(g, 4, 6 + sq, 3, 2, 'rgba(255,255,255,0.75)');
  }, 2, 1, 16, 16);
  const bat = sheetTexture((g, f) => {
    const up = f === 0;
    px(g, 6, 7, 5, 4, '#4a3b5e'); px(g, 7, 6, 3, 2, '#4a3b5e'); // body+ears
    px(g, 7, 8, 1, 1, '#ff5b7a'); px(g, 9, 8, 1, 1, '#ff5b7a');
    const wy = up ? 2 : 7;
    px(g, 0, wy, 6, 3, '#6b557f'); px(g, 11, wy, 6, 3, '#6b557f');
    px(g, 0, wy + 3, 4, 2, '#57436a'); px(g, 13, wy + 3, 4, 2, '#57436a');
    if (!up) { px(g, 6, 11, 1, 2, '#4a3b5e'); px(g, 10, 11, 1, 2, '#4a3b5e'); }
  }, 2, 1, 18, 14);
  const zombie = sheetTexture((g, f) => {
    const st = f === 1 ? 1 : 0;
    px(g, 4, 16 + st, 3, 6, '#3d4a2e'); px(g, 9, 16 - st, 3, 6, '#3d4a2e');
    px(g, 3, 8, 10, 8, '#5a6b45'); px(g, 3, 8, 10, 2, '#6d8154');
    px(g, 0, 9, 3, 3, '#7da05e'); px(g, 13, 9, 3, 3, '#7da05e'); // reaching arms
    px(g, 4, 1, 8, 7, '#8fae6d'); px(g, 9, 3, 2, 1, '#20242c'); px(g, 5, 3, 2, 1, '#20242c');
    px(g, 5, 6, 5, 1, '#3d4a2e');
    if (f === 1) px(g, 10, 2, 3, 2, '#a33b3b');
  }, 2, 1, 16, 24);
  const eye = sheetTexture((g, f) => {
    px(g, 2, 3, 14, 10, '#e8e8f0'); px(g, 2, 3, 14, 2, '#ffffff');
    px(g, 7, 5, 5, 6, '#c0392b'); px(g, 8, 6, 3, 3, '#20242c'); px(g, 9, 7, 1, 1, '#ffffff');
    const wig = f === 0 ? 0 : 1;
    for (let i = 0; i < 5; i++) { px(g, 3 + i * 3, 13 + ((i + wig) % 2), 2, 3, '#b9b9cc'); }
    px(g, 2, 13, 3, 2, '#e8e8f0'); px(g, 13, 13, 3, 2, '#e8e8f0');
  }, 2, 1, 18, 16);
  const wren = sheetTexture((g) => {
    px(g, 4, 18, 3, 5, '#2e2438'); px(g, 10, 18, 3, 5, '#2e2438');
    px(g, 2, 9, 12, 10, '#5b4a7a'); px(g, 2, 9, 12, 2, '#77609c');
    px(g, 12, 10, 3, 5, '#e8b08a');
    px(g, 3, 1, 10, 8, '#f0c49c');
    px(g, 2, 0, 12, 4, '#463862'); px(g, 2, 4, 3, 6, '#463862'); px(g, 11, 4, 3, 6, '#463862'); // hood
    px(g, 9, 4, 2, 2, '#20242c'); px(g, 5, 4, 2, 2, '#20242c');
    px(g, 6, 7, 4, 1, '#b97a52');
    // lantern in hand
    px(g, 13, 14, 2, 1, '#8a6a3b'); px(g, 13, 15, 4, 5, '#2b1c0e');
    px(g, 14, 16, 2, 3, '#ffd27a');
  }, 1, 1, 18, 24);
  const torch = sheetTexture((g, f) => {
    px(g, 3, 8, 2, 8, '#7a5636'); px(g, 3, 8, 2, 2, '#5f4128');
    const fl = f === 0 ? 0 : 1;
    px(g, 2 - fl, 3, 4, 5, '#ff8a2a'); px(g, 3 - fl, 1 + fl, 2, 3, '#ffc95e'); px(g, 3, 4, 2, 3, '#ffe9a8');
  }, 2, 1, 8, 16);

  // tools (drawn pointing up-right, pivot at grip bottom-left)
  const tool = (draw) => sheetTexture(draw, 1, 1, 20, 20);
  const pickR = tool(g => { px(g, 9, 8, 3, 11, '#7a5636'); px(g, 4, 4, 13, 3, '#9aa3ad'); px(g, 4, 4, 3, 5, '#9aa3ad'); px(g, 14, 4, 3, 5, '#9aa3ad'); });
  const pickC = tool(g => { px(g, 9, 8, 3, 11, '#7a5636'); px(g, 4, 4, 13, 3, '#e07b3f'); px(g, 4, 4, 3, 6, '#e07b3f'); px(g, 14, 4, 3, 6, '#e07b3f'); px(g, 5, 4, 2, 1, '#ffb35c'); });
  const pickE = tool(g => { px(g, 9, 8, 3, 11, '#5d3b1e'); px(g, 4, 4, 13, 3, '#22b8d8'); px(g, 4, 4, 3, 6, '#22b8d8'); px(g, 14, 4, 3, 6, '#22b8d8'); px(g, 5, 4, 2, 1, '#a5f3fc'); });
  const swordR = tool(g => { px(g, 9, 12, 3, 6, '#5d3b1e'); px(g, 7, 10, 7, 2, '#c98a3d'); px(g, 9, 1, 3, 10, '#9aa3ad'); px(g, 10, 1, 1, 3, '#d5dbe2'); });
  const swordW = tool(g => { px(g, 9, 12, 3, 6, '#5d3b1e'); px(g, 7, 10, 7, 2, '#8a6844'); px(g, 9, 1, 3, 10, '#b98c5a'); });
  const swordC = tool(g => { px(g, 9, 12, 3, 6, '#5d3b1e'); px(g, 7, 10, 7, 2, '#c98a3d'); px(g, 9, 1, 3, 10, '#e07b3f'); px(g, 10, 1, 1, 4, '#ffb35c'); });
  const swordE = tool(g => { px(g, 9, 12, 3, 6, '#2b1c0e'); px(g, 7, 10, 7, 2, '#22b8d8'); px(g, 9, 1, 3, 10, '#22b8d8'); px(g, 10, 1, 1, 5, '#a5f3fc'); });
  const axeR = tool(g => { px(g, 9, 9, 3, 10, '#7a5636'); px(g, 11, 4, 7, 6, '#9aa3ad'); px(g, 11, 4, 7, 2, '#d5dbe2'); });
  const axeI = tool(g => { px(g, 9, 9, 3, 10, '#5d3b1e'); px(g, 11, 4, 7, 6, '#c97e3f'); px(g, 11, 4, 7, 2, '#ffb35c'); });

  // Warden parts
  const wardenTorso = sheetTexture(g => {
    const rnd = rng32(99);
    px(g, 0, 0, 48, 56, '#4c4258');
    const cs = ['#5d5169', '#3e3549', '#665978'];
    for (let i = 0; i < 90; i++) { g.fillStyle = cs[Math.floor(rnd() * 3)]; g.fillRect(Math.floor(rnd() * 45), Math.floor(rnd() * 53), 3, 3); }
    px(g, 0, 0, 48, 3, '#7a6c8f'); px(g, 0, 53, 48, 3, '#2c2638');
    // glowing core
    px(g, 20, 22, 8, 8, '#22b8d8'); px(g, 22, 24, 4, 4, '#a5f3fc'); px(g, 18, 20, 12, 12, 'rgba(34,184,216,0.25)');
  }, 1, 1, 48, 56);
  const wardenHead = sheetTexture(g => {
    px(g, 2, 4, 28, 20, '#55496b'); px(g, 2, 4, 28, 3, '#7a6c8f');
    px(g, 7, 11, 6, 4, '#22b8d8'); px(g, 19, 11, 6, 4, '#22b8d8'); // eyes
    px(g, 8, 12, 2, 2, '#d9fbff'); px(g, 20, 12, 2, 2, '#d9fbff');
    px(g, 10, 19, 12, 2, '#2c2638'); // mouth slit
    // crown shards
    px(g, 3, 0, 4, 6, '#22b8d8'); px(g, 14, -0, 4, 8, '#22b8d8'); px(g, 25, 0, 4, 6, '#22b8d8');
  }, 1, 1, 32, 26);
  const wardenArm = sheetTexture(g => {
    const rnd = rng32(7);
    px(g, 2, 0, 12, 36, '#4c4258');
    for (let i = 0; i < 22; i++) { g.fillStyle = ['#5d5169', '#3e3549'][Math.floor(rnd() * 2)]; g.fillRect(3 + Math.floor(rnd() * 9), Math.floor(rnd() * 33), 3, 3); }
    px(g, 0, 34, 16, 6, '#55496b'); // fist
    px(g, 2, 38, 3, 4, '#8a97a8'); px(g, 7, 39, 3, 4, '#8a97a8'); px(g, 12, 38, 3, 4, '#8a97a8');
  }, 1, 1, 16, 42);

  return { player, slimeG, slimeB, bat, zombie, eye, wren, torch, wardenTorso, wardenHead, wardenArm,
    tools: { pickRusted: pickR, pickCopper: pickC, pickEmber: pickE, swordRusted: swordR, swordWood: swordW, swordCopper: swordC, swordEmber: swordE, axeRusted: axeR, axeIron: axeI } };
}

// Hills silhouette strip (repeat x), drawn as jagged ridge filled down.
export function makeHillTexture(seed, baseCol, hiCol, amp) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d'); const rnd = rng32(seed);
  const pts = [];
  let y = 60;
  for (let x = 0; x <= 512; x += 16) { y += (rnd() - 0.5) * amp * 2; y = Math.max(28, Math.min(96, y)); pts.push([x, y]); }
  g.beginPath(); g.moveTo(0, 128);
  for (const [x, yy] of pts) g.lineTo(x, yy);
  g.lineTo(512, 128); g.closePath();
  g.fillStyle = baseCol; g.fill();
  // value banding + speckle so the mass is not one flat tone (Pixelcore round r01)
  g.save(); g.clip();
  for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(255,255,255,${0.03 + i * 0.012})`; g.fillRect(0, 30 + i * 20, 512, 9); }
  for (let i = 0; i < 260; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.07)';
    g.fillRect(Math.floor(rnd() * 510), 34 + Math.floor(rnd() * 92), 3, 2);
  }
  g.restore();
  g.strokeStyle = hiCol; g.lineWidth = 3; g.beginPath();
  pts.forEach(([x, yy], i) => i ? g.lineTo(x, yy) : g.moveTo(x, yy)); g.stroke();
  // sparse pine silhouettes on the ridge (far plane)
  g.fillStyle = baseCol;
  for (let i = 0; i < 13; i++) {
    const [x, yy] = pts[Math.floor(rnd() * pts.length)];
    const tx = x + 6, ty = yy - 2;
    g.beginPath(); g.moveTo(tx, ty - 10); g.lineTo(tx - 4, ty); g.lineTo(tx + 4, ty); g.closePath(); g.fill();
    g.fillRect(tx - 1, ty, 2, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeCloudTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 48;
  const g = c.getContext('2d'); const rnd = rng32(42);
  g.fillStyle = 'rgba(255,255,255,0.92)';
  const blob = (x, y, w, h) => { g.beginPath(); g.ellipse(x, y, w, h, 0, 0, Math.PI * 2); g.fill(); };
  for (let i = 0; i < 9; i++) blob(24 + rnd() * 80, 20 + rnd() * 10, 12 + rnd() * 18, 6 + rnd() * 6);
  g.fillRect(18, 22, 92, 8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Small HUD icons (data URLs) for items/resources.
export function makeIcons(spr) {
  const draw32 = (fn) => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.translate(16, 16); g.scale(1.6, 1.6); g.translate(-10, -10); fn(g); return c.toDataURL(); };
  const blockIcon = (colA, colB, top) => draw32(g => {
    px(g, 2, 2, 16, 16, colA);
    if (top) { px(g, 2, 2, 16, 5, top); }
    else { const rnd = rng32(5); for (let i = 0; i < 8; i++) { g.fillStyle = colB; g.fillRect(3 + Math.floor(rnd() * 13), 4 + Math.floor(rnd() * 11), 2, 2); } }
    px(g, 2, 2, 16, 1, 'rgba(255,255,255,0.25)'); px(g, 2, 17, 16, 1, 'rgba(0,0,0,0.3)');
  });
  const fromSheet = (tex, frameX, fw, fh, w = 20, h = 20) => {
    const img = tex.image; const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    g.drawImage(img, frameX * fw, 0, fw, fh, 16 - w / 2, 16 - h / 2, w, h);
    return c.toDataURL();
  };
  const iconsObj = {
    pickRusted: fromSheet(spr.tools.pickRusted, 0, 20, 20, 26, 26),
    pickCopper: fromSheet(spr.tools.pickCopper, 0, 20, 20, 26, 26),
    pickEmber: fromSheet(spr.tools.pickEmber, 0, 20, 20, 26, 26),
    swordRusted: fromSheet(spr.tools.swordRusted, 0, 20, 20, 26, 26),
    swordWood: fromSheet(spr.tools.swordWood, 0, 20, 20, 26, 26),
    swordCopper: fromSheet(spr.tools.swordCopper, 0, 20, 20, 26, 26),
    swordEmber: fromSheet(spr.tools.swordEmber, 0, 20, 20, 26, 26),
    axeRusted: fromSheet(spr.tools.axeRusted, 0, 20, 20, 26, 26),
    axeIron: fromSheet(spr.tools.axeIron, 0, 20, 20, 26, 26),
    torchItm: fromSheet(spr.torch, 0, 8, 16, 16, 30),
    wood: draw32(g => { px(g, 3, 7, 14, 6, '#8a6844'); px(g, 3, 7, 3, 6, '#c8a06a'); px(g, 8, 9, 5, 1, '#6b4a2b'); }),
    dirt: blockIcon('#6f4e2e', '#59391f'),
    plank: blockIcon('#ad814f', '#7d5a33'),
    stone: draw32(g => { px(g, 2, 2, 16, 16, '#7d838f'); px(g, 2, 9, 16, 1, '#565d6b'); px(g, 9, 2, 1, 7, '#565d6b'); px(g, 2, 17, 16, 1, 'rgba(0,0,0,0.25)'); }),
    brick: blockIcon('#6e4856', '#3c2630'),
    benchItm: draw32(g => {
      px(g, 2, 6, 16, 4, '#a67c4e'); px(g, 2, 6, 16, 1, '#c8a06a');
      px(g, 3, 10, 3, 8, '#6b4a2b'); px(g, 14, 10, 3, 8, '#6b4a2b');
      px(g, 4, 3, 5, 3, '#d8b98a'); px(g, 11, 3, 6, 3, '#9aa3ad'); px(g, 11, 3, 6, 1, '#d5dbe2');
      px(g, 7, 10, 6, 2, '#7d5a33');
    }),
    copper: draw32(g => { px(g, 6, 8, 9, 7, '#7d838f'); px(g, 8, 9, 4, 3, '#e07b3f'); px(g, 9, 9, 2, 1, '#ffb35c'); px(g, 12, 12, 3, 2, '#e07b3f'); }),
    ember: draw32(g => { px(g, 9, 3, 3, 13, '#22b8d8'); px(g, 5, 8, 3, 8, '#22b8d8'); px(g, 14, 9, 3, 7, '#22b8d8'); px(g, 9, 3, 1, 8, '#a5f3fc'); px(g, 5, 8, 1, 4, '#a5f3fc'); }),
    gel: draw32(g => { px(g, 7, 9, 10, 8, 'rgba(74,222,128,0.9)'); px(g, 9, 7, 6, 3, 'rgba(74,222,128,0.9)'); px(g, 9, 10, 3, 2, 'rgba(255,255,255,0.8)'); }),
    tonic: draw32(g => { px(g, 9, 3, 2, 4, '#8a6844'); px(g, 7, 6, 6, 3, '#c98a3d'); px(g, 6, 9, 8, 10, '#e07b3f'); px(g, 7, 10, 2, 6, 'rgba(255,233,176,0.85)'); }),
    idol: draw32(g => { px(g, 6, 5, 8, 12, '#55496b'); px(g, 8, 8, 2, 2, '#22b8d8'); px(g, 5, 3, 2, 4, '#22b8d8'); px(g, 13, 3, 2, 4, '#22b8d8'); px(g, 8, 14, 4, 1, '#2c2638'); }),
    heart: draw32(g => { px(g, 6, 6, 8, 5, '#ff4757'); px(g, 4, 8, 12, 4, '#ff4757'); px(g, 6, 12, 8, 3, '#ff4757'); px(g, 8, 15, 4, 2, '#ff4757'); px(g, 7, 8, 3, 2, '#ff8f9d'); }),
  };
  // hotbar slot item ids alias to resource icons
  iconsObj.dirtBlk = iconsObj.dirt; iconsObj.plankBlk = iconsObj.plank;
  iconsObj.stoneBlk = iconsObj.stone; iconsObj.brickBlk = iconsObj.brick;
  return iconsObj;
}
