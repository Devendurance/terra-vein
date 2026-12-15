// TERRAVEIN world generation + data. Seeded, deterministic. Tiles are Uint8.
export const TILE = {
  AIR: 0, DIRT: 1, GRASS: 2, STONE: 3, DEEP: 4, SAND: 5, LOG: 6, PLANK: 7,
  LEAF: 8, COPPER: 9, EMBER: 10, BRICK: 11, BENCH: 12, WATER: 13, LAVA: 14,
};
export const SOLID = new Set([TILE.DIRT, TILE.GRASS, TILE.STONE, TILE.DEEP, TILE.SAND, TILE.LOG, TILE.PLANK, TILE.COPPER, TILE.EMBER, TILE.BRICK, TILE.BENCH]);
export const UNBREAKABLE = (t, y, H) => y >= H - 1;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const WORLD_W = 480, WORLD_H = 180;

export function genWorld(seed) {
  const W = WORLD_W, H = WORLD_H;
  const rng = mulberry32(seed);
  const tiles = new Uint8Array(W * H);
  const idx = (x, y) => y * W + x;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? TILE.AIR : tiles[idx(x, y)];
  const set = (x, y, t) => { if (x >= 0 && y >= 0 && x < W && y < H) tiles[idx(x, y)] = t; };

  // 1D value-noise heightmap (two octaves), flattened at spawn
  const baseY = Math.floor(H * 0.30);
  const cols = [];
  for (let i = 0; i < W / 16 + 2; i++) cols.push(rng() * 2 - 1);
  const surf = new Int16Array(W);
  for (let x = 0; x < W; x++) {
    const f = x / 16;
    const i0 = Math.floor(f), fr = f - i0;
    const s = (a, b, t) => a + (b - a) * (t * t * (3 - 2 * t));
    let h = baseY + Math.round(s(cols[i0], cols[i0 + 1], fr) * 7 + (rng() - 0.5) * 2);
    const cx = W / 2;
    const dcx = Math.abs(x - cx);
    if (dcx < 6) h = baseY;
    else if (dcx < 15) { const t = (dcx - 6) / 9; h = Math.round(baseY * (1 - t) + h * t); }
    surf[x] = Math.max(12, Math.min(H - 40, h));
  }
  // smooth the heightmap so slopes walk in 1-tile steps (jumpable)
  for (let pass = 0; pass < 2; pass++) {
    const src = Int16Array.from(surf);
    for (let x = 2; x < W - 2; x++) {
      let sum = 0; for (let dx = -2; dx <= 2; dx++) sum += src[x + dx];
      surf[x] = Math.round(sum / 5);
    }
  }

  // ponds: depress a few basins
  const ponds = [];
  for (let p = 0; p < 3; p++) {
    const px = 40 + Math.floor(rng() * (W - 80));
    if (Math.abs(px - W / 2) < 30) continue;
    const pw = 6 + Math.floor(rng() * 6);
    let spill = 1e9;
    for (let x = px - pw; x <= px + pw; x++) spill = Math.min(spill, surf[x]);
    spill += 2;
    for (let x = px - pw; x <= px + pw; x++) {
      surf[x] = Math.max(surf[x], spill + 1);
      ponds.push([x, spill]);
    }
    ponds.push([px, spill, pw]);
  }

  // strata
  for (let x = 0; x < W; x++) {
    const sy = surf[x];
    for (let y = sy; y < H; y++) {
      let t;
      const d = y - sy;
      if (y === H - 1) t = TILE.DEEP;
      else if (d === 0) t = TILE.GRASS;
      else if (d < 4) t = TILE.DIRT;
      else if (y < H * 0.52) t = TILE.STONE;
      else t = TILE.DEEP;
      if (d >= 2 && rng() < 0.06) t = TILE.DIRT; // dirt pockets in stone
      set(x, y, t);
    }
  }
  // sand in pond basins
  for (let x = 0; x < W; x++) {
    const sy = surf[x];
    let nearPond = false;
    for (const p of ponds) if (p.length === 3 && Math.abs(x - p[0]) <= p[2]) nearPond = true;
    if (nearPond) { set(x, sy, TILE.SAND); set(x, sy + 1, TILE.SAND); set(x, sy + 2, TILE.SAND); }
  }
  // water fill
  for (const p of ponds) {
    if (p.length !== 3) continue;
    const [px, spill, pw] = p;
    for (let x = px - pw; x <= px + pw; x++)
      for (let y = spill; y < surf[x]; y++) set(x, y, TILE.WATER);
  }

  // caves: wandering worms + chambers
  const carve = (x, y, r) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
      if (dx * dx + dy * dy <= r * r + rng() * 2) {
        const xx = x + dx, yy = y + dy;
        if (xx > 1 && xx < W - 2 && yy > surf[xx] + 5 && yy < H - 3) set(xx, yy, TILE.AIR);
      }
  };
  for (let w = 0; w < 30; w++) {
    let x = 6 + Math.floor(rng() * (W - 12));
    let y = surf[x] + 8 + Math.floor(rng() * (H * 0.5));
    let ang = rng() * Math.PI * 2;
    const steps = 60 + Math.floor(rng() * 170);
    for (let s = 0; s < steps; s++) {
      carve(x, y, rng() < 0.18 ? 2 : 1);
      ang += (rng() - 0.5) * 0.7;
      x += Math.round(Math.cos(ang) * 1.6); y += Math.round(Math.sin(ang) * 1.2);
      x = Math.max(4, Math.min(W - 5, x)); y = Math.max(surf[x] + 6, Math.min(H - 6, y));
    }
  }
  for (let c = 0; c < 12; c++) {
    const x = 8 + Math.floor(rng() * (W - 16));
    const y = surf[x] + 14 + Math.floor(rng() * (H * 0.55));
    carve(x, y, 3 + Math.floor(rng() * 3));
  }

  // ores
  const vein = (type, count, yMinFn, yMaxFn, sizeFn) => {
    for (let i = 0; i < count; i++) {
      const x = 3 + Math.floor(rng() * (W - 6));
      const y = Math.floor(yMinFn(x) + rng() * (yMaxFn(x) - yMinFn(x)));
      const n = sizeFn();
      let cx = x, cy = y;
      for (let k = 0; k < n; k++) {
        if (at(cx, cy) === TILE.STONE || at(cx, cy) === TILE.DEEP) set(cx, cy, type);
        cx += Math.floor(rng() * 3) - 1; cy += Math.floor(rng() * 3) - 1;
      }
    }
  };
  vein(TILE.COPPER, 90, x => surf[x] + 6, x => H * 0.62, () => 3 + Math.floor(rng() * 4));
  vein(TILE.EMBER, 46, x => H * 0.66, x => H - 10, () => 2 + Math.floor(rng() * 4));

  // lava pools deep (in caves / low spots)
  for (let x = 3; x < W - 3; x++) {
    for (let y = Math.floor(H * 0.8); y < H - 3; y++) {
      if (at(x, y) === TILE.AIR && SOLID.has(at(x, y + 1)) && rng() < 0.20) {
        let run = 0;
        while (at(x + run, y) === TILE.AIR && SOLID.has(at(x + run, y + 1)) && run < 7) {
          set(x + run, y, TILE.LAVA); run++;
        }
      }
    }
  }

  // trees (trunk = LOG tiles, canopy = LEAF blobs). Spawn clearing stays bare.
  const trees = [];
  for (let x = 8; x < W - 8; x++) {
    if (Math.abs(x - W / 2) < 9) continue;
    if (at(x, surf[x]) !== TILE.GRASS) continue;
    if (rng() > 0.10) continue;
    const h = 4 + Math.floor(rng() * 3);
    const topY = surf[x] - h;
    for (let y = topY; y < surf[x]; y++) set(x, y, TILE.LOG);
    for (let dy = -2; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) === 2 && Math.abs(dy) === 2) continue;
      if (at(x + dx, topY + dy) === TILE.AIR) set(x + dx, topY + dy, TILE.LEAF);
    }
    trees.push({ x, baseY: surf[x], h });
  }

  // flowers/grass tufts as LEAF singles on some surface (decor, non-solid)
  for (let x = 4; x < W - 4; x += 1) {
    if (at(x, surf[x]) === TILE.GRASS && at(x, surf[x] - 1) === TILE.AIR && rng() < 0.07) set(x, surf[x] - 1, TILE.LEAF);
  }

  return { W, H, tiles, surf, seed, trees, spawnX: W / 2, spawnY: surf[W / 2] };
}

// ---- items & recipes -------------------------------------------------------
export const ITEM_DEFS = {
  pickRusted:  { name: 'Rusted Pickaxe', kind: 'pick', tier: 1, speed: 1.0, minePower: 1 },
  pickCopper:  { name: 'Copper Pickaxe', kind: 'pick', tier: 2, speed: 1.7, minePower: 2 },
  pickEmber:   { name: 'Ember Pickaxe', kind: 'pick', tier: 3, speed: 2.8, minePower: 3 },
  swordRusted: { name: 'Rusted Sword', kind: 'sword', tier: 1, dmg: 7, swing: 0.42 },
  swordWood:   { name: 'Wooden Sword', kind: 'sword', tier: 1, dmg: 11, swing: 0.40 },
  swordCopper: { name: 'Copper Sword', kind: 'sword', tier: 2, dmg: 17, swing: 0.38 },
  swordEmber:  { name: 'Ember Blade', kind: 'sword', tier: 3, dmg: 30, swing: 0.34, magic: true },
  axeRusted:   { name: 'Rusted Axe', kind: 'axe', tier: 1, speed: 1.2 },
  axeIron:     { name: 'Hardwood Axe', kind: 'axe', tier: 2, speed: 2.0 },
  dirtBlk:     { name: 'Dirt Block', kind: 'block', res: 'dirt', tile: TILE.DIRT },
  plankBlk:    { name: 'Plank Block', kind: 'block', res: 'plank', tile: TILE.PLANK },
  stoneBlk:    { name: 'Stone Block', kind: 'block', res: 'stone', tile: TILE.STONE },
  brickBlk:    { name: 'Ember Brick', kind: 'block', res: 'brick', tile: TILE.BRICK },
  torchItm:    { name: 'Torch', kind: 'torch' },
  benchItm:    { name: 'Workbench', kind: 'bench' },
  tonic:       { name: 'Ember Tonic', kind: 'tonic' },
  idol:        { name: 'Umbral Idol', kind: 'idol' },
  gel:         { name: 'Gel', kind: 'res' },
  wood:        { name: 'Wood', kind: 'res' },
  copper:      { name: 'Copper Ore', kind: 'res' },
  ember:       { name: 'Ember Crystal', kind: 'res' },
  heart:       { name: 'Starheart', kind: 'res' },
};
export const RES_NAMES = { wood: 'Wood', dirt: 'Dirt', stone: 'Stone', plank: 'Planks', copper: 'Copper', ember: 'Ember', brick: 'Brick', gel: 'Gel', tonic: 'Ember Tonic', idol: 'Umbral Idol', heart: 'Starheart' };
// resources kept in the bag (all stackable counts)
export const BAG_RES = ['wood', 'dirt', 'stone', 'plank', 'copper', 'ember', 'brick', 'gel', 'tonic', 'idol', 'heart'];

export const RECIPES = [
  { id: 'bench', name: 'Workbench', icon: 'benchItm', needs: { wood: 10 }, gives: { benchItm: 1 }, station: false, desc: 'Place it (RMB). Unlocks fine crafting nearby.' },
  { id: 'torch', name: 'Torch ×3', icon: 'torchItm', needs: { wood: 1, gel: 1 }, gives: { torchItm: 3 }, station: false, desc: 'Carry light into the dark. Place with RMB / PLACE.' },
  { id: 'plank', name: 'Planks ×2', icon: 'plankBlk', needs: { wood: 1 }, gives: { plank: 2 }, station: false, desc: 'Building blocks with a finished face.' },
  { id: 'swordWood', name: 'Wooden Sword', icon: 'swordWood', needs: { wood: 8 }, gives: { swordWood: 1 }, station: false, desc: 'Better than rust. Barely.' },
  { id: 'axeIron', name: 'Hardwood Axe', icon: 'axeIron', needs: { wood: 6, stone: 4 }, gives: { axeIron: 1 }, station: true, desc: 'Fells timber far faster.' },
  { id: 'pickCopper', name: 'Copper Pickaxe', icon: 'pickCopper', needs: { copper: 8, wood: 2 }, gives: { pickCopper: 1 }, station: true, desc: 'Cracks deepstone. Can mine ember ore.' },
  { id: 'swordCopper', name: 'Copper Sword', icon: 'swordCopper', needs: { copper: 8, wood: 2 }, gives: { swordCopper: 1 }, station: true, desc: 'A honest blade.' },
  { id: 'brick', name: 'Ember Brick ×2', icon: 'brickBlk', needs: { stone: 4, ember: 1 }, gives: { brick: 2 }, station: true, desc: 'For arenas that say: come here, Warden.' },
  { id: 'tonic', name: 'Ember Tonic', icon: 'tonic', needs: { ember: 2 }, gives: { tonic: 1 }, station: true, desc: 'Restores 60 HP. Press H to drink.' },
  { id: 'pickEmber', name: 'Ember Pickaxe', icon: 'pickEmber', needs: { ember: 6, wood: 4 }, gives: { pickEmber: 1 }, station: true, desc: 'The deepstone fears this.' },
  { id: 'swordEmber', name: 'Ember Blade', icon: 'swordEmber', needs: { ember: 6, wood: 3 }, gives: { swordEmber: 1 }, station: true, desc: 'Every swing looses a magic bolt.' },
  { id: 'idol', name: 'Umbral Idol', icon: 'idol', needs: { ember: 8 }, gives: { idol: 1 }, station: true, desc: 'USE it (from crafting) to summon the Umbral Warden.', use: 'summon' },
];
