// TERRAVEIN — main engine. Three.js (OrthographicCamera, instanced tile
// shader, computed per-tile light) + Pixelcore method (planes / forms /
// materials / light operators / deterministic steps). See DECISIONS.md.
import * as THREE from 'three';
import { TILE, SOLID, UNBREAKABLE, WORLD_W, WORLD_H, genWorld, ITEM_DEFS, BAG_RES, RES_NAMES, RECIPES } from './world.js';
import { makeAtlasTexture, makeSprites, makeIcons, makeHillTexture, makeCloudTexture, TILE_CELLS, CRACK_CELLS, ATLAS_COLS } from './art.js';
import { AudioSys } from './audio.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const SAVE_KEY = 'terra-vein-save-v1';
const SET_KEY = 'terra-vein-settings-v1';

// ---------- settings ----------
let settings = { master: 80, music: 70, sfx: 85, shake: true, quality: 1 };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SET_KEY) || '{}')); } catch (e) {}
function saveSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (e) {} }
const audio = new AudioSys(settings, saveSettings);

// ---------- three setup ----------
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b5e0);
const camera = new THREE.OrthographicCamera(-10, 10, 7.5, -7.5, -100, 100);

const atlasTex = makeAtlasTexture();
const spr = makeSprites();
const icons = makeIcons(spr);

// sky gradient plane (redrawn by time of day)
const skyCanvas = document.createElement('canvas'); skyCanvas.width = 4; skyCanvas.height = 256;
const skyTex = new THREE.CanvasTexture(skyCanvas); skyTex.colorSpace = THREE.SRGBColorSpace;
const skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 36), new THREE.MeshBasicMaterial({ map: skyTex, depthWrite: false }));
skyMesh.position.set(240, 30, -30); skyMesh.renderOrder = -10; scene.add(skyMesh);

function glowTexture(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const sunTex = glowTexture('rgba(255,240,190,1)', 'rgba(255,180,60,0)');
const moonTex = glowTexture('rgba(230,238,255,1)', 'rgba(140,170,255,0)');
const emberGlowTex = glowTexture('rgba(160,240,255,0.95)', 'rgba(34,184,216,0)');
const fireGlowTex = glowTexture('rgba(255,200,110,0.95)', 'rgba(255,120,30,0)');
const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, depthWrite: false, transparent: true, opacity: 0.95 }));
sun.scale.set(6.5, 6.5, 1); sun.position.z = -25; scene.add(sun);
const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, depthWrite: false, transparent: true, opacity: 0.95 }));
moon.scale.set(5, 5, 1); moon.position.z = -25; scene.add(moon);

// stars (local patch follows the camera; see updateSky)
const starPoints = (() => {
  const n = 260, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 160; pos[i * 3 + 1] = Math.random() * 30; pos[i * 3 + 2] = -24; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xcfe0ff, size: 0.16, transparent: true, opacity: 0, depthWrite: false });
  const pts = new THREE.Points(geo, mat); pts.renderOrder = -9; pts.position.set(WORLD_W / 2, -60, 0); scene.add(pts);
  return pts;
})();

// parallax hills (texture offset = slow layer; mesh spans the world)
function hillLayer(seed, base, hi, y, h, rep, opacity) {
  const tex = makeHillTexture(seed, base, hi, 16);
  tex.repeat.set(rep, 1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(760, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false }));
  m.position.set(WORLD_W / 2, y, -14); m.renderOrder = -8; scene.add(m);
  return m;
}
const hillsFar = hillLayer(11, '#5d7d5a', '#86a87f', -54, 36, 14, 0.95);
const hillsMid = hillLayer(23, '#3d5c3a', '#5d8a55', -52, 24, 10, 1);
hillsFar.position.z = -16; hillsMid.position.z = -12;

// clouds
const cloudTex = makeCloudTexture();
const clouds = [];
for (let i = 0; i < 14; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.38, depthWrite: false }));
  const w = 5 + Math.random() * 4;
  s.scale.set(w, w * 0.34, 1); s.position.z = -20; s.renderOrder = -7;
  s.userData = { bx: Math.random() * (WORLD_W + 120) - 60, y: Math.random() * 2, sp: 0.25 + Math.random() * 0.4 };
  scene.add(s); clouds.push(s);
}

// ---------- tile instancing ----------
const MAXI = 7000;
function tileMesh(transparent) {
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index; geo.attributes.position = base.attributes.position; geo.attributes.uv = base.attributes.uv;
  const aPos = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 2), 2);
  const aCell = new THREE.InstancedBufferAttribute(new Float32Array(MAXI), 1);
  const aTint = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 3), 3);
  const aMisc = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 2), 2); // alpha, depth01
  aPos.setUsage(THREE.DynamicDrawUsage); aCell.setUsage(THREE.DynamicDrawUsage);
  aTint.setUsage(THREE.DynamicDrawUsage); aMisc.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aPos', aPos); geo.setAttribute('aCell', aCell); geo.setAttribute('aTint', aTint); geo.setAttribute('aMisc', aMisc);
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: atlasTex }, uMode: { value: 0 }, uTime: { value: 0 } },
    transparent, depthWrite: !transparent,
    vertexShader: `
      attribute vec2 aPos; attribute float aCell; attribute vec3 aTint; attribute vec2 aMisc;
      varying vec2 vUv; varying vec3 vTint; varying float vAlpha; varying float vDepth; varying float vCell;
      void main(){
        float col = mod(aCell, 16.0); float row = floor(aCell / 16.0);
        vUv = vec2((col + uv.x) / 16.0, 1.0 - (row + (1.0 - uv.y)) / 16.0);
        vTint = aTint; vAlpha = aMisc.x; vDepth = aMisc.y; vCell = aCell;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy + aPos, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uTex; uniform float uMode; uniform float uTime;
      varying vec2 vUv; varying vec3 vTint; varying float vAlpha; varying float vDepth; varying float vCell;
      void main(){
        vec2 uv2 = vUv;
        if (vCell > 18.5 && vCell < 20.5) uv2.x += sin(uTime * 1.7 + gl_FragCoord.x * 0.05) * 0.012; // water shimmer
        if (vCell > 19.5 && vCell < 21.5) uv2.y += sin(uTime * 0.9 + gl_FragCoord.y * 0.08) * 0.008; // lava crawl
        vec4 tex = texture2D(uTex, uv2);
        vec3 col = tex.rgb * vTint;
        if (uMode > 0.5 && uMode < 1.5) col = tex.rgb;                       // albedo
        else if (uMode > 1.5 && uMode < 2.5) col = vec3(dot(vTint, vec3(0.33))); // light
        else if (uMode > 2.5) { float b = floor(vDepth * 5.0) / 5.0; col = mix(vec3(0.05,0.35,0.9), vec3(1.0,0.3,0.75), b); } // depth planes
        gl_FragColor = vec4(col, tex.a * vAlpha);
        if (tex.a * vAlpha < 0.01) discard;
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData = { aPos, aCell, aTint, aMisc, mat };
  return mesh;
}
const tileMeshOpaque = tileMesh(false); tileMeshOpaque.position.z = 0; tileMeshOpaque.renderOrder = 0; scene.add(tileMeshOpaque);
const wallMesh = tileMesh(false); wallMesh.position.z = -0.6; wallMesh.renderOrder = -1; scene.add(wallMesh);
const fluidMesh = tileMesh(true); fluidMesh.position.z = 0.15; fluidMesh.renderOrder = 2; scene.add(fluidMesh);
const crackMesh = tileMesh(true); crackMesh.position.z = 0.3; crackMesh.renderOrder = 3; scene.add(crackMesh);
const tileMeshes = [tileMeshOpaque, wallMesh, fluidMesh, crackMesh];

function pushInstance(mesh, x, y, cell, r, g, b, alpha, depth01) {
  const u = mesh.userData; const i = u.count || 0; if (i >= MAXI) return;
  u.aPos.array[i * 2] = x; u.aPos.array[i * 2 + 1] = y;
  u.aCell.array[i] = cell;
  u.aTint.array[i * 3] = r; u.aTint.array[i * 3 + 1] = g; u.aTint.array[i * 3 + 2] = b;
  u.aMisc.array[i * 2] = alpha; u.aMisc.array[i * 2 + 1] = depth01;
  u.count = i + 1;
}
function flushMesh(mesh) {
  const u = mesh.userData;
  mesh.geometry.instanceCount = u.count || 0;
  u.aPos.needsUpdate = true; u.aCell.needsUpdate = true; u.aTint.needsUpdate = true; u.aMisc.needsUpdate = true;
  u.count = 0;
}

// target highlight
const hlCanvas = document.createElement('canvas'); hlCanvas.width = hlCanvas.height = 32;
{
  const g = hlCanvas.getContext('2d');
  g.strokeStyle = '#ffd27a'; g.lineWidth = 3;
  g.strokeRect(2, 2, 28, 28);
  g.fillStyle = '#ffd27a';
  [[2, 2], [26, 2], [2, 26], [26, 26]].forEach(([x, y]) => g.fillRect(x - 1, y - 1, 6, 6));
}
const hlTex = new THREE.CanvasTexture(hlCanvas); hlTex.magFilter = THREE.NearestFilter;
const highlight = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.12),
  new THREE.MeshBasicMaterial({ map: hlTex, transparent: true, depthWrite: false }));
highlight.position.z = 0.5; highlight.renderOrder = 5; highlight.visible = false; scene.add(highlight);

// ---------- sprites helpers ----------
function sheetSprite(tex, cols, rows, wTiles, hTiles) {
  const t = tex.clone(); t.needsUpdate = true;
  t.repeat.set(1 / cols, 1 / rows);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(wTiles, hTiles),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.1 }));
  m.userData.cols = cols; m.userData.rows = rows;
  m.userData.setFrame = (c, r = 0) => { t.offset.set(c / cols, 1 - (r + 1) / rows); };
  m.userData.setFrame(0, 0);
  return m;
}
const texLoader = new THREE.TextureLoader();
function iconTexture(key) {
  const t = texLoader.load(icons[key] || icons.wood);
  t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const dropTextures = {};
for (const k of ['wood', 'dirt', 'stone', 'plank', 'copper', 'ember', 'brick', 'gel', 'torchItm', 'benchItm', 'heart']) dropTextures[k] = iconTexture(k);

// ---------- particles ----------
const P_MAX = 900;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(P_MAX * 3), pCol = new Float32Array(P_MAX * 4);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
pGeo.setAttribute('aCol', new THREE.BufferAttribute(pCol, 4).setUsage(THREE.DynamicDrawUsage));
const pSize = new Float32Array(P_MAX).fill(0);
const pSizeAttr = new THREE.InstancedBufferAttribute(pSize, 1); // unused placeholder kept simple: use Points w/ custom shader below
const pMat = new THREE.ShaderMaterial({
  uniforms: { uScale: { value: 600 } }, transparent: true, depthWrite: false,
  vertexShader: `attribute vec4 aCol; varying vec4 vC; uniform float uScale;
    void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position,1.0);
    gl_PointSize = aCol.a > 0.001 ? uScale * 0.09 : 0.0; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec4 vC; void main(){ gl_FragColor = vec4(vC.rgb, vC.a); }`,
});
const points = new THREE.Points(pGeo, pMat); points.frustumCulled = false; points.position.z = 0.8; points.renderOrder = 6; scene.add(points);
const particles = [];
for (let i = 0; i < P_MAX; i++) particles.push({ life: 0, vx: 0, vy: 0, x: 0, y: 0, grav: 0, r: 1, g: 1, b: 1 });
let pCursor = 0;
function spawnP(x, y, vx, vy, life, r, g, b, grav = 14) {
  const p = particles[pCursor]; pCursor = (pCursor + 1) % P_MAX;
  p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.r = r; p.g = g; p.b = b; p.grav = grav;
}
function burst(x, y, n, cols, speed = 3, life = 0.5, grav = 14) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = (0.3 + Math.random() * 0.7) * speed;
    const c = cols[Math.floor(Math.random() * cols.length)];
    spawnP(x, y, Math.cos(a) * s, Math.sin(a) * s - 1, life * (0.5 + Math.random() * 0.8),
      ((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, grav);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < P_MAX; i++) {
    const p = particles[i];
    if (p.life > 0) {
      p.life -= dt; p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const a = clamp(p.life / (p.max || 0.5), 0, 1);
      pPos[i * 3] = p.x; pPos[i * 3 + 1] = -p.y; pPos[i * 3 + 2] = 0;
      pCol[i * 4] = p.r; pCol[i * 4 + 1] = p.g; pCol[i * 4 + 2] = p.b; pCol[i * 4 + 3] = a;
    } else { pCol[i * 4 + 3] = 0; pPos[i * 3 + 1] = -999; }
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.aCol.needsUpdate = true;
}

// ---------- game state ----------
const HARDNESS = { [TILE.DIRT]: .35, [TILE.GRASS]: .35, [TILE.SAND]: .3, [TILE.LEAF]: .12, [TILE.LOG]: .55, [TILE.PLANK]: .45, [TILE.STONE]: 1.15, [TILE.DEEP]: 1.9, [TILE.COPPER]: 1.5, [TILE.EMBER]: 2.6, [TILE.BRICK]: 1.3, [TILE.BENCH]: .6 };
const DROP_MAP = { [TILE.DIRT]: ['dirt', 1], [TILE.GRASS]: ['dirt', 1], [TILE.SAND]: ['dirt', 1], [TILE.STONE]: ['stone', 1], [TILE.DEEP]: ['stone', 1], [TILE.LOG]: ['wood', 1], [TILE.PLANK]: ['plank', 1], [TILE.COPPER]: ['copper', 2], [TILE.EMBER]: ['ember', 2], [TILE.BRICK]: ['brick', 1] };
const REQ_TIER = { [TILE.EMBER]: 2, [TILE.DEEP]: 2 };

const G = {
  state: 'loading', paused: false,
  world: null, torches: new Set(), diffs: {},
  cam: { x: WORLD_W / 2, y: 40, tx: 0, ty: 0 },
  time: 0, clockSec: 8 * 3600, day: 1, cycleStarted: false,
  inv: null, tools: null, ownedTools: null, sel: 1,
  enemies: [], drops: [], projectiles: [],
  stats: { mined: 0, crafted: 0, kills: 0, deaths: 0, playSec: 0 },
  objectiveIdx: 0, flags: {},
  boss: null, bossDown: false,
  mineTarget: null, mineProg: 0, swingT: -1, swingCd: 0, placeCd: 0,
  shake: 0, dmgs: [], dlgQueue: null, dlgIdx: 0, dlgChars: 0, dlgTimer: 0,
  hudDirty: true, invDirty: true, spawnTimer: 0, saveTimer: 0, objTimer: 0,
  viewMode: 0, windPhase: 0,
};
function defaultInv() {
  const res = {}; for (const r of BAG_RES) res[r] = 0;
  return { res, items: { torchItm: 0, benchItm: 0 } };
}
function defaultTools() { return { pick: 'pickRusted', sword: 'swordRusted', axe: 'axeRusted' }; }

const hasSave = () => { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } };
function saveData() {
  if (!G.world) return null;
  return {
    seed: G.world.seed, diffs: G.diffs, torches: [...G.torches],
    px: player.x, py: player.y, hp: player.hp,
    inv: G.inv, tools: G.tools, ownedTools: [...G.ownedTools], sel: G.sel,
    clockSec: G.clockSec, day: G.day, stats: G.stats, objectiveIdx: G.objectiveIdx,
    flags: G.flags, bossDown: G.bossDown,
  };
}
function saveGame() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(saveData())); } catch (e) {} }
function loadSaveData() { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { return null; } }

// ---------- world access ----------
const wAt = (x, y) => { if (!G.world) return TILE.AIR; x = Math.floor(x); y = Math.floor(y); if (x < 0 || x >= WORLD_W) return TILE.DEEP; if (y < 0) return TILE.AIR; if (y >= WORLD_H) return TILE.DEEP; return G.world.tiles[y * WORLD_W + x]; };
const isSolidAt = (x, y) => SOLID.has(wAt(x, y));
function setTile(x, y, t, record = true) {
  x = Math.floor(x); y = Math.floor(y);
  if (!G.world || x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return;
  G.world.tiles[y * WORLD_W + x] = t;
  if (record) G.diffs[x + ',' + y] = t;
  G.hudDirty = true;
}
const torchKey = (x, y) => x + ',' + y;
function addTorch(x, y, record = true) { G.torches.add(torchKey(x, y)); }
function removeTorch(x, y) { G.torches.delete(torchKey(x, y)); }

// ---------- entities ----------
const player = {
  x: WORLD_W / 2, y: 30, vx: 0, vy: 0, w: 0.72, h: 1.42, hp: 100, maxHp: 100,
  face: 1, onGround: false, coyote: 0, jumpBuf: 0, iframes: 0, hurtT: 0, animT: 0, inWater: false, lastHurt: -9,
};
const playerGroup = new THREE.Group(); scene.add(playerGroup);
const playerBody = sheetSprite(spr.player, 6, 1, 1.06, 1.59); playerBody.position.y = 0.08; playerGroup.add(playerBody);
const toolSprite = sheetSprite(spr.tools.pickRusted, 1, 1, 0.85, 0.85);
{ // pivot at grip: shift geometry so origin = grip point
  toolSprite.geometry = toolSprite.geometry.clone();
  toolSprite.geometry.translate(0.28, -0.28, 0);
}
toolSprite.position.set(0.3, 0.12, 0.4); playerGroup.add(toolSprite);
const playerGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireGlowTex, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
playerGlow.scale.set(5, 5, 1); playerGlow.position.z = 0.6; playerGroup.add(playerGlow);

function setToolSprite(itemId) {
  const key = { pickRusted: 'pickRusted', pickCopper: 'pickCopper', pickEmber: 'pickEmber', swordRusted: 'swordRusted', swordWood: 'swordWood', swordCopper: 'swordCopper', swordEmber: 'swordEmber', axeRusted: 'axeRusted', axeIron: 'axeIron' }[itemId];
  if (!key || !spr.tools[key]) return;
  const t = spr.tools[key].clone(); t.needsUpdate = true; t.repeat.set(1, 1);
  toolSprite.material.map = t; toolSprite.material.needsUpdate = true;
}

const wrenGroup = new THREE.Group(); scene.add(wrenGroup);
const wrenBody = sheetSprite(spr.wren, 1, 1, 1.02, 1.36); wrenBody.position.y = 0.05; wrenGroup.add(wrenBody);
const wrenGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireGlowTex, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
wrenGlow.scale.set(3.2, 3.2, 1); wrenGlow.position.set(0.65, 0.1, 0.5); wrenGroup.add(wrenGlow);
const wren = { x: WORLD_W / 2 + 3, y: 30 };

function makeEnemyMesh(kind) {
  const grp = new THREE.Group();
  let body;
  if (kind === 'slimeG') body = sheetSprite(spr.slimeG, 2, 1, 0.95, 0.95);
  else if (kind === 'slimeB') body = sheetSprite(spr.slimeB, 2, 1, 0.95, 0.95);
  else if (kind === 'bat') body = sheetSprite(spr.bat, 2, 1, 1.05, 0.82);
  else if (kind === 'zombie') body = sheetSprite(spr.zombie, 2, 1, 1.06, 1.59);
  else body = sheetSprite(spr.eye, 2, 1, 1.1, 0.98);
  body.position.y = 0.05; grp.add(body); grp.userData.body = body;
  scene.add(grp);
  return grp;
}
function makeBossMesh() {
  const grp = new THREE.Group();
  const torso = sheetSprite(spr.wardenTorso, 1, 1, 3.2, 3.7); torso.position.y = -0.4; grp.add(torso);
  const head = sheetSprite(spr.wardenHead, 1, 1, 2.1, 1.7); head.position.set(0, 1.85, 0.2); grp.add(head);
  const armL = sheetSprite(spr.wardenArm, 1, 1, 1.05, 2.8); armL.geometry = armL.geometry.clone(); armL.geometry.translate(0, -1.2, 0);
  armL.position.set(-2.1, 1.1, 0.1); grp.add(armL);
  const armR = sheetSprite(spr.wardenArm, 1, 1, 1.05, 2.8); armR.geometry = armR.geometry.clone(); armR.geometry.translate(0, -1.2, 0);
  armR.position.set(2.1, 1.1, 0.1); grp.add(armR);
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: emberGlowTex, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  core.scale.set(3.1, 3.1, 1); core.position.set(0, -0.3, 0.6); grp.add(core);
  grp.userData = { torso, head, armL, armR, core };
  scene.add(grp);
  return grp;
}

// torch sprite pool
const torchPool = [];
for (let i = 0; i < 90; i++) {
  const s = sheetSprite(spr.torch, 2, 1, 0.5, 1.0); s.visible = false; s.position.z = 0.35; scene.add(s);
  const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireGlowTex, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
  gl.scale.set(2.6, 2.6, 1); gl.visible = false; scene.add(gl);
  torchPool.push({ s, gl });
}

// ---------- physics ----------
function moveEntity(e, dt, opts = {}) {
  const hw = e.w / 2, hh = e.h / 2;
  const overlapped = () => {
    const out = [];
    const x0 = Math.floor(e.x - hw), x1 = Math.floor(e.x + hw - 0.001);
    const y0 = Math.floor(e.y - hh), y1 = Math.floor(e.y + hh - 0.001);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++)
      if (isSolidAt(tx, ty)) out.push([tx, ty]);
    return out;
  };
  // X axis (resolve by travel direction — robust against multi-tile overlap)
  e.x += e.vx * dt;
  let hitX = false;
  let hits = overlapped();
  if (hits.length) {
    hitX = true;
    if (e.vx > 0) e.x = Math.min(...hits.map(h => h[0])) - hw - 0.001;
    else if (e.vx < 0) e.x = Math.max(...hits.map(h => h[0])) + 1 + hw + 0.001;
    else { // embedded sideways: push to nearest free side
      const left = Math.min(...hits.map(h => h[0])) - hw - 0.001;
      const right = Math.max(...hits.map(h => h[0])) + 1 + hw + 0.001;
      e.x = Math.abs(e.x - left) < Math.abs(e.x - right) ? left : right;
    }
    e.vx = 0;
  }
  // Y axis
  e.y += e.vy * dt;
  e.onGround = false;
  hits = overlapped();
  if (hits.length) {
    if (e.vy > 0) { e.y = Math.min(...hits.map(h => h[1])) - hh - 0.001; e.onGround = true; }
    else if (e.vy < 0) e.y = Math.max(...hits.map(h => h[1])) + 1 + hh + 0.001;
    else {
      const up = Math.min(...hits.map(h => h[1])) - hh - 0.001;
      const down = Math.max(...hits.map(h => h[1])) + 1 + hh + 0.001;
      e.y = Math.abs(e.y - up) < Math.abs(e.y - down) ? up : down;
      e.onGround = e.y === up;
    }
    e.vy = 0;
  }
  e.x = clamp(e.x, 1 + hw, WORLD_W - 1 - hw);
  e.y = clamp(e.y, hh, WORLD_H - 1 - hh);
  return hitX;
}
function tileUnder(e) { return wAt(Math.floor(e.x), Math.floor(e.y + e.h / 2 + 0.1)); }
function inFluid(e) {
  const t = wAt(Math.floor(e.x), Math.floor(e.y + e.h / 4));
  return t === TILE.WATER ? 'water' : t === TILE.LAVA ? 'lava' : null;
}

// ---------- input ----------
const input = {
  keys: new Set(), left: false, right: false, up: false, jumpHeld: false,
  useHeld: false, placeHeld: false, mouseX: 0, mouseY: 0, mouseWorld: { x: 0, y: 0 },
  aimVec: null, aimTouch: false, jumpPressed: false, interactPressed: false,
};
const canvas = renderer.domElement;
function screenToWorld(cx, cy) {
  const r = canvas.getBoundingClientRect();
  const nx = ((cx - r.left) / r.width) * 2 - 1, ny = 1 - ((cy - r.top) / r.height) * 2;
  const v = new THREE.Vector3(nx, ny, 0).unproject(camera);
  return { x: v.x, y: v.y };
}
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (G.state !== 'playing' || G.paused) return;
  audio.unlock();
  if (document.body.classList.contains('touch')) return; // touch uses buttons/zone
  if (e.button === 0) input.useHeld = true;
  if (e.button === 2) input.placeHeld = true;
  const w = screenToWorld(e.clientX, e.clientY); input.mouseWorld = w;
});
window.addEventListener('pointerup', e => {
  if (e.button === 0) input.useHeld = false;
  if (e.button === 2) input.placeHeld = false;
});
canvas.addEventListener('pointermove', e => { input.mouseWorld = screenToWorld(e.clientX, e.clientY); });
canvas.addEventListener('wheel', e => {
  if (G.state !== 'playing') return;
  e.preventDefault();
  selectSlot(G.sel + (e.deltaY > 0 ? 1 : -1));
}, { passive: false });

const GAME_KEYS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '];
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (GAME_KEYS.includes(k) && G.state === 'playing') e.preventDefault();
  if (G.state === 'title' || G.paused || G.state === 'dead' || G.state === 'victory') {
    if (k === 'arrowdown' || k === 'arrowup') { menuNav(k === 'arrowdown' ? 1 : -1, e); return; }
    if (k === 'escape' && G.paused) { togglePause(false); return; }
  }
  if (e.repeat) return;
  input.keys.add(k);
  if (k === ' ' || k === 'w' || k === 'arrowup') { input.jumpPressed = true; input.jumpHeld = true; }
  if (k === 'escape') {
    if (G.dlgQueue) { advanceDialogue(); return; }
    if ($('craft-modal') && !$('craft-modal').classList.contains('hidden')) { closeCraft(); return; }
    if (G.state === 'playing') togglePause(!G.paused);
    return;
  }
  if (G.state !== 'playing' || G.paused) return;
  if (k === 'e') { if (G.dlgQueue) advanceDialogue(); else input.interactPressed = true; }
  if (k === 'tab') { e.preventDefault(); toggleCraft(); }
  if (k === 'h') useTonic();
  if (k >= '1' && k <= '8') selectSlot(parseInt(k, 10));
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase(); input.keys.delete(k);
  if (k === ' ' || k === 'w' || k === 'arrowup') input.jumpHeld = false;
});

// touch controls
const isTouchDevice = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
if (isTouchDevice) document.body.classList.add('touch');
function bindHold(el, on, off) {
  if (!el) return;
  const start = e => { e.preventDefault(); audio.unlock(); on(); el.classList.add('held'); };
  const end = e => { e.preventDefault(); off && off(); el.classList.remove('held'); };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end); el.addEventListener('pointerleave', end); el.addEventListener('pointercancel', end);
}
bindHold($('btn-t-left'), () => input.left = true, () => input.left = false);
bindHold($('btn-t-right'), () => input.right = true, () => input.right = false);
bindHold($('btn-t-up'), () => { input.jumpPressed = true; input.jumpHeld = true; }, () => input.jumpHeld = false);
bindHold($('btn-jump-t'), () => { input.jumpPressed = true; input.jumpHeld = true; }, () => input.jumpHeld = false);
bindHold($('btn-act'), () => { if (G.dlgQueue) advanceDialogue(); else { input.useHeld = true; input.interactPressed = true; } }, () => input.useHeld = false);
bindHold($('btn-place'), () => input.placeHeld = true, () => input.placeHeld = false);
// aim zone (right thumb drag = aim stick)
{
  const zone = $('aim-zone'), ret = $('aim-reticle');
  let id = null, sx = 0, sy = 0;
  zone.addEventListener('pointerdown', e => {
    if (G.state !== 'playing') return;
    id = e.pointerId; sx = e.clientX; sy = e.clientY;
    zone.setPointerCapture(id); input.aimTouch = true;
    ret.style.display = 'block'; ret.style.left = e.clientX + 'px'; ret.style.top = e.clientY + 'px';
    ret.style.position = 'fixed';
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const len = Math.hypot(dx, dy);
    if (len > 8) {
      const nx = dx / len, ny = -dy / len;
      const mag = clamp(len / 70, 0.2, 1);
      input.aimVec = { x: nx * mag, y: ny * mag };
      // aim point in world for mining/attack
      input.mouseWorld = { x: player.x + nx * 4.2 * mag + player.face * 0.5, y: player.y - ny * 4.2 * mag };
    }
    ret.style.left = e.clientX + 'px'; ret.style.top = e.clientY + 'px';
  });
  const end = e => { if (e.pointerId === id) { id = null; input.aimVec = null; input.aimTouch = false; ret.style.display = 'none'; } };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
}
// gamepad edge state
let gpPrev = {};
function pollGamepad() {
  const gps = navigator.getGamepads ? navigator.getGamepads() : [];
  let gp = null; for (const g of gps) if (g && g.connected) { gp = g; break; }
  input.gp = { move: 0, jump: false, use: false, place: false, aim: null };
  if (!gp) return;
  const ax = gp.axes[0] || 0, ay = -(gp.axes[1] || 0);
  input.gp.move = Math.abs(ax) > 0.18 ? ax : 0;
  const dpadL = gp.buttons[14]?.pressed, dpadR = gp.buttons[15]?.pressed;
  if (dpadL) input.gp.move = -1; if (dpadR) input.gp.move = 1;
  input.gp.jump = !!gp.buttons[0]?.pressed;
  input.gp.use = !!gp.buttons[2]?.pressed;
  input.gp.place = !!gp.buttons[1]?.pressed;
  const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
  if (Math.hypot(rx, ry) > 0.35) {
    input.gp.aim = { x: rx, y: -ry };
    input.mouseWorld = { x: player.x + rx * 4.5, y: player.y + ry * 4.5 };
  }
  if (input.gp.jump && !gpPrev.jump) input.jumpPressed = true;
  input.jumpHeld = input.gp.jump || input.jumpHeld;
  if (gp.buttons[9]?.pressed && !gpPrev.start && G.state === 'playing') togglePause(!G.paused);
  gpPrev = { jump: input.gp.jump, start: !!gp.buttons[9]?.pressed };
}

// ---------- hotbar / inventory ----------
function currentTool(kind) { return ITEM_DEFS[G.tools[kind]]; }
function slotDefs() {
  return [
    { item: G.tools.pick, kind: 'pick' }, { item: G.tools.sword, kind: 'sword' }, { item: G.tools.axe, kind: 'axe' },
    { item: 'dirtBlk', kind: 'block', res: 'dirt' }, { item: 'plankBlk', kind: 'block', res: 'plank' },
    { item: 'stoneBlk', kind: 'block', res: 'stone' }, { item: 'torchItm', kind: 'torch' }, { item: 'benchItm', kind: 'bench' },
  ];
}
function slotCount(sd) {
  if (sd.kind === 'block') return G.inv.res[sd.res] || 0;
  if (sd.kind === 'torch') return G.inv.items.torchItm || 0;
  if (sd.kind === 'bench') return G.inv.items.benchItm || 0;
  return 0;
}
function buildHotbar() {
  const hb = $('hotbar'); hb.innerHTML = '';
  slotDefs().forEach((sd, i) => {
    const d = document.createElement('div');
    d.className = 'slot' + (G.sel === i + 1 ? ' sel' : '') + ((sd.kind === 'block' || sd.kind === 'torch' || sd.kind === 'bench') && slotCount(sd) === 0 ? ' empty' : '');
    const img = document.createElement('img'); img.src = icons[sd.item]; img.alt = ITEM_DEFS[sd.item].name;
    d.appendChild(img);
    const key = document.createElement('span'); key.className = 'key'; key.textContent = i + 1; d.appendChild(key);
    const c = slotCount(sd);
    if (c > 0 || sd.kind === 'block') { const cnt = document.createElement('span'); cnt.className = 'cnt'; cnt.textContent = c; d.appendChild(cnt); }
    d.title = ITEM_DEFS[sd.item].name;
    d.addEventListener('pointerdown', e => { e.preventDefault(); selectSlot(i + 1, true); });
    d.addEventListener('mouseenter', () => audio.hover());
    hb.appendChild(d);
  });
}
function selectSlot(n, silent = false) {
  G.sel = ((n - 1) % 8 + 8) % 8 + 1;
  const sd = slotDefs()[G.sel - 1];
  if (sd.kind === 'pick' || sd.kind === 'sword' || sd.kind === 'axe') setToolSprite(sd.item);
  else setToolSprite(G.tools[sd.kind === 'block' ? 'pick' : 'pick']);
  buildHotbar();
  if (!silent) audio.click();
}
function buildResChips() {
  const wrap = $('res-chips'); wrap.innerHTML = '';
  const order = ['wood', 'stone', 'dirt', 'plank', 'copper', 'ember', 'gel', 'tonic', 'idol', 'heart'];
  let shown = 0;
  for (const r of order) {
    const n = G.inv.res[r] || 0;
    if (!n) continue;
    const iconKey = { wood: 'wood', stone: 'stone', dirt: 'dirt', plank: 'plank', copper: 'copper', ember: 'ember', gel: 'gel', tonic: 'tonic', idol: 'idol', heart: 'heart' }[r];
    const d = document.createElement('div'); d.className = 'chip';
    d.innerHTML = `<img src="${icons[iconKey]}" alt="">${RES_NAMES[r] || r} ×${n}`;
    wrap.appendChild(d);
    if (++shown >= 6) break;
  }
}
function addRes(res, n, silent = false) {
  G.inv.res[res] = (G.inv.res[res] || 0) + n;
  G.invDirty = true;
  if (!silent) { /* pickup sound played by drop collect */ }
}
function buildHearts() {
  const wrap = $('hearts');
  if (wrap.dataset.hp === String(Math.round(player.hp))) return;
  wrap.dataset.hp = String(Math.round(player.hp));
  wrap.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    const fill = clamp((player.hp - i * 20) / 20, 0, 1);
    const s = document.createElement('span');
    s.className = 'heart' + (fill <= 0 ? ' off' : '');
    const gid = 'hg' + i;
    s.innerHTML = `<svg viewBox="0 0 32 30" width="26" height="24"><defs><linearGradient id="${gid}"><stop offset="${fill * 100}%" stop-color="#ff4757"/><stop offset="${fill * 100}%" stop-color="#3a3a44"/></linearGradient></defs><path fill="url(#${gid})" stroke="#20060a" stroke-width="1.6" d="M16 28 C8 21 3 16.5 3 10.2 C3 5.4 6.6 2 10.8 2 C13.4 2 15.4 3.4 16 5.4 C16.6 3.4 18.6 2 21.2 2 C25.4 2 29 5.4 29 10.2 C29 16.5 24 21 16 28Z"/></svg>`;
    wrap.appendChild(s);
  }
}

// ---------- toasts & damage numbers ----------
function toast(text) {
  const w = $('toast-wrap');
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = text;
  w.appendChild(d);
  while (w.children.length > 3) w.firstChild.remove();
  setTimeout(() => d.remove(), 2650);
}
const dmgPool = [];
for (let i = 0; i < 28; i++) { const d = document.createElement('div'); d.className = 'dmg hidden'; $('dmg-layer').appendChild(d); dmgPool.push(d); }
let dmgCursor = 0;
function worldToScreen(x, y) {
  const v = new THREE.Vector3(x, -y, 0).project(camera);
  return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
}
function dmgNum(x, y, text, cls = '') {
  const d = dmgPool[dmgCursor]; dmgCursor = (dmgCursor + 1) % dmgPool.length;
  const s = worldToScreen(x, y);
  d.className = 'dmg ' + cls;
  d.textContent = text;
  d.style.left = (s.x + (Math.random() - 0.5) * 18) + 'px';
  d.style.top = (s.y - 14) + 'px';
  d.style.animation = 'none'; void d.offsetWidth; d.style.animation = '';
}

// ---------- dialogue (Wren) ----------
const INTRO_LINES = [
  'Oh! Good — you\'re awake. The lantern was getting lonely.',
  'I\'m Wren, keeper of this hollow. Above us: sun, trees, trouble at night. Below us: everything worth having.',
  'Hold LMB with your axe to chop wood. Ten wood makes a Workbench — press TAB to craft.',
  'Build a little shelter before dark. The eyes come out when the sun goes.',
  'Dig deep for ember crystal. Craft the Umbral Idol… and summon the Warden somewhere sturdy. Ready, Vein-Digger?',
];
function showDialogue(lines, voice = false) {
  G.dlgQueue = lines; G.dlgIdx = 0; G.dlgChars = 0; G.dlgTimer = 0;
  $('dialogue').classList.remove('hidden');
  $('dlg-next').textContent = '▼ E / TAP';
  if (voice) audio.wrenVoice();
  audio.click();
}
function advanceDialogue() {
  if (!G.dlgQueue) return;
  const full = G.dlgQueue[G.dlgIdx];
  if (G.dlgChars < full.length) { G.dlgChars = full.length; $('dlg-text').textContent = full; return; }
  G.dlgIdx++; G.dlgChars = 0;
  if (G.dlgIdx >= G.dlgQueue.length) { G.dlgQueue = null; $('dialogue').classList.add('hidden'); audio.back(); return; }
  audio.hover();
}
function updateDialogue(dt) {
  if (!G.dlgQueue) return;
  const full = G.dlgQueue[G.dlgIdx];
  G.dlgTimer += dt;
  if (G.dlgTimer > 0.018) { G.dlgTimer = 0; G.dlgChars = Math.min(full.length, G.dlgChars + 1); $('dlg-text').textContent = full.slice(0, G.dlgChars); }
}
$('dialogue').addEventListener('pointerdown', e => { e.preventDefault(); advanceDialogue(); });
const WREN_TIPS = [
  'Torches are cheap courage. One wood, one gel — slimes provide.',
  'Copper hides in stone. Ember hides deeper, where the lava dreams.',
  'The Warden hates a prepared arena. Platforms, lanterns, exits.',
  'Your lantern lights a small mercy around you. Place torches to push back the dark.',
  'Deepstone needs a copper pick. Ember ore demands it. Plan the descent.',
];
let wrenTipIdx = 0;
function talkToWren() {
  if (G.objectiveIdx === 0 && (G.inv.res.wood || 0) < 5) showDialogue(['See those trees? Hold LMB with the axe (slot 3) against a trunk. Wood first, heroics second.']);
  else if (G.objectiveIdx <= 2) showDialogue(['Ten wood, one Workbench. TAB opens crafting. Place it with RMB, then craft by standing near.']);
  else if (!G.bossDown && G.objectiveIdx === 7) showDialogue(['That Idol hums. Build your arena, light it like a throne room… then press TAB and USE the Idol. I\'ll be watching from a safe existential distance.']);
  else { showDialogue([WREN_TIPS[wrenTipIdx % WREN_TIPS.length]]); wrenTipIdx++; }
}

// ---------- objectives ----------
const OBJECTIVES = [
  { text: 'Chop wood — hold LMB on a tree trunk', check: () => (G.inv.res.wood || 0) >= 5 },
  { text: 'Craft a Workbench — press TAB (10 wood)', check: () => (G.inv.items.benchItm || 0) > 0 || tileExists(TILE.BENCH) },
  { text: 'Place the Workbench — select slot 8, hold RMB', check: () => G.flags.benchPlaced || tileExists(TILE.BENCH) },
  { text: 'Dig below the surface: gather 4 Copper Ore', check: () => (G.inv.res.copper || 0) >= 4 },
  { text: 'Craft a Copper Pickaxe at the bench', check: () => G.tools.pick === 'pickCopper' || G.tools.pick === 'pickEmber' },
  { text: 'Descend deep: mine 4 Ember Crystal', check: () => (G.inv.res.ember || 0) >= 4 },
  { text: 'Craft the Umbral Idol (8 Ember)', check: () => (G.inv.res.idol || 0) >= 1 },
  { text: 'Summon the Umbral Warden — TAB → USE Idol', check: () => G.bossDown },
  { text: 'The Warden has fallen. The vein is yours — dig on!', check: () => false },
];
function tileExists(t) {
  if (!G.world) return false;
  for (let i = 0; i < G.world.tiles.length; i++) if (G.world.tiles[i] === t) return true;
  return false;
}
function updateObjectives() {
  const o = OBJECTIVES[G.objectiveIdx];
  if (!o) return;
  $('objective').textContent = o.text;
  if (o.check()) {
    G.objectiveIdx++;
    const nx = OBJECTIVES[G.objectiveIdx];
    $('objective').textContent = nx ? nx.text : '';
    toast('Objective complete ◆');
    audio.heal();
  }
}

// ---------- crafting ----------
function nearBench() {
  const px = Math.floor(player.x), py = Math.floor(player.y);
  for (let y = py - 5; y <= py + 5; y++) for (let x = px - 5; x <= px + 5; x++)
    if (wAt(x, y) === TILE.BENCH) return true;
  return false;
}
function canAfford(needs) { for (const k in needs) if ((G.inv.res[k] || 0) < needs[k]) return false; return true; }
function renderCraft() {
  const list = $('craft-list'); list.innerHTML = '';
  const bench = nearBench();
  $('craft-station-note').textContent = bench ? '◆ Workbench in reach — full crafting unlocked' : 'Hand-crafting only — place a Workbench for the fine recipes';
  for (const r of RECIPES) {
    const row = document.createElement('div'); row.className = 'recipe';
    const stationOk = !r.station || bench;
    const afford = canAfford(r.needs);
    const ownedTool = (r.gives.pickCopper && G.tools.pick === 'pickCopper') || (r.gives.pickEmber && G.tools.pick === 'pickEmber') ||
      (r.gives.swordCopper && G.tools.sword === 'swordCopper') || (r.gives.swordEmber && G.tools.sword === 'swordEmber') ||
      (r.gives.swordWood && (G.tools.sword === 'swordWood' || G.tools.sword === 'swordCopper' || G.tools.sword === 'swordEmber')) ||
      (r.gives.axeIron && G.tools.axe === 'axeIron');
    const costHtml = Object.entries(r.needs).map(([k, n]) => {
      const have = G.inv.res[k] || 0;
      return `<span class="${have >= n ? '' : 'lack'}">${RES_NAMES[k] || k} ${have}/${n}</span>`;
    }).join(' · ');
    const isIdol = r.id === 'idol';
    const btnLabel = isIdol ? ((G.inv.res.idol || 0) > 0 ? 'SUMMON!' : 'CRAFT') : (ownedTool ? 'OWNED' : 'CRAFT');
    row.innerHTML = `<img src="${icons[r.icon]}" alt=""><div><div class="rname">${r.name}${r.station ? ' <span style="color:var(--dim);font-size:11px">⚒ BENCH</span>' : ''}</div><div class="rdesc">${r.desc}</div><div class="rcost">${costHtml}</div></div>`;
    const b = document.createElement('button'); b.className = 'btn small' + (isIdol && (G.inv.res.idol || 0) > 0 ? ' primary' : '');
    b.textContent = btnLabel;
    b.disabled = !(isIdol && (G.inv.res.idol || 0) > 0 ? stationOk : (afford && stationOk && !ownedTool));
    if (r.station && !bench) b.title = 'Needs a Workbench nearby';
    b.addEventListener('mouseenter', () => audio.hover());
    b.addEventListener('click', () => isIdol && (G.inv.res.idol || 0) > 0 ? useIdol() : craftRecipe(r));
    row.appendChild(b);
    list.appendChild(row);
  }
}
function craftRecipe(r) {
  if (!canAfford(r.needs)) { audio.denied(); return; }
  for (const k in r.needs) G.inv.res[k] -= r.needs[k];
  G.stats.crafted++;
  for (const [k, n] of Object.entries(r.gives)) {
    if (k in G.inv.res) G.inv.res[k] += n;
    else if (k === 'torchItm' || k === 'benchItm') G.inv.items[k] += n;
    else { // tool upgrade
      const kind = k.startsWith('pick') ? 'pick' : k.startsWith('sword') ? 'sword' : 'axe';
      G.tools[kind] = k; G.ownedTools.add(k);
      setToolSprite(k);
      selectSlot(kind === 'pick' ? 1 : kind === 'sword' ? 2 : 3, true);
      toast('Equipped: ' + ITEM_DEFS[k].name);
    }
  }
  audio.craft();
  G.invDirty = true;
  renderCraft();
}
function toggleCraft() {
  const m = $('craft-modal');
  const open = m.classList.contains('hidden');
  if (open) { renderCraft(); m.classList.remove('hidden'); document.body.classList.add('crafting'); audio.click(); }
  else closeCraft();
}
function closeCraft() { $('craft-modal').classList.add('hidden'); document.body.classList.remove('crafting'); audio.back(); }
$('craft-close').addEventListener('click', closeCraft);
$('btn-craft').addEventListener('click', () => { audio.unlock(); toggleCraft(); });
$('btn-craft').addEventListener('mouseenter', () => audio.hover());

// ---------- items use ----------
function useTonic() {
  if (G.state !== 'playing' || G.paused) return;
  if ((G.inv.res.tonic || 0) <= 0) { toast('No Ember Tonic — craft one at a bench'); audio.denied(); return; }
  if (player.hp >= player.maxHp) { toast('Already at full glow'); audio.denied(); return; }
  G.inv.res.tonic--; player.hp = Math.min(player.maxHp, player.hp + 60);
  dmgNum(player.x, player.y - 1.2, '+60', 'heal');
  burst(player.x, player.y, 14, [0x7dff9a, 0xbaffc9], 2, 0.6, -2);
  audio.heal(); G.invDirty = true;
}
$('btn-heal').addEventListener('click', useTonic);
function useIdol() {
  if ((G.inv.res.idol || 0) <= 0) { audio.denied(); return; }
  G.inv.res.idol--;
  closeCraft();
  summonBoss();
  G.invDirty = true;
}

// ---------- drops ----------
const dropGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
const dropMats = {};
function dropMat(kind) {
  if (!dropMats[kind]) {
    const cols = { wood: 0x8a6844, dirt: 0x6f4e2e, stone: 0x7d838f, plank: 0xad814f, copper: 0xe07b3f, ember: 0x22b8d8, brick: 0x6e4856, gel: 0x4ade80, torchItm: 0xffc95e, benchItm: 0xa67c4e, heart: 0xff4757 };
    dropMats[kind] = new THREE.MeshBasicMaterial({ color: cols[kind] || 0xffffff });
  }
  return dropMats[kind];
}
function spawnDrop(kind, x, y, n = 1) {
  const grp = new THREE.Group();
  const cube = new THREE.Mesh(dropGeo, dropMat(kind));
  grp.add(cube);
  const texKey = kind === 'benchItm' ? 'benchItm' : kind;
  if (dropTextures[texKey]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dropTextures[texKey], transparent: true }));
    sp.scale.set(0.55, 0.55, 1); sp.position.z = 0.3; grp.add(sp);
  }
  grp.position.set(x, -y, 0.3);
  scene.add(grp);
  G.drops.push({ kind, n, x, y, vx: (Math.random() - 0.5) * 2, vy: -3, grp, t: Math.random() * 6, life: 90 });
}
function updateDrops(dt) {
  for (let i = G.drops.length - 1; i >= 0; i--) {
    const d = G.drops[i];
    d.t += dt; d.life -= dt;
    if (d.life <= 0) { scene.remove(d.grp); G.drops.splice(i, 1); continue; }
    const dx = player.x - d.x, dy = player.y - d.y;
    const dd = dx * dx + dy * dy;
    if (dd < 3.2 && G.state === 'playing') { // magnet
      d.vx += dx * 26 * dt; d.vy += dy * 26 * dt;
    } else {
      d.vy += 16 * dt;
      // simple ground rest
      if (isSolidAt(Math.floor(d.x), Math.floor(d.y + 0.35))) { d.y = Math.floor(d.y + 0.35) - 0.35; d.vy = Math.abs(d.vy) > 1.5 ? -d.vy * 0.35 : 0; d.vx *= 0.8; }
    }
    d.x += d.vx * dt; d.y += d.vy * dt;
    d.grp.position.set(d.x, -(d.y + Math.sin(d.t * 4) * 0.06), 0.3);
    d.grp.rotation.y += dt * 2;
    if (dd < 0.75 && G.state === 'playing') {
      collectDrop(d);
      scene.remove(d.grp); G.drops.splice(i, 1);
    }
  }
}
function collectDrop(d) {
  if (d.kind === 'torchItm' || d.kind === 'benchItm') G.inv.items[d.kind] += d.n;
  else if (d.kind === 'heart') { player.hp = Math.min(player.maxHp, player.hp + 40); dmgNum(player.x, player.y - 1.2, '+40', 'heal'); }
  else G.inv.res[d.kind] = (G.inv.res[d.kind] || 0) + d.n;
  const label = d.kind === 'heart' ? '+40 HP' : `+${d.n} ${RES_NAMES[d.kind] || ITEM_DEFS[d.kind]?.name || d.kind}`;
  dmgNum(d.x, d.y - 0.6, label, '');
  audio.pickup();
  G.invDirty = true;
}

// ---------- enemies ----------
function enemyStats(kind) {
  return {
    slimeG: { hp: 22, dmg: 6, speed: 2.2, w: 0.85, h: 0.8, fly: false },
    slimeB: { hp: 34, dmg: 9, speed: 2.6, w: 0.85, h: 0.8, fly: false },
    bat: { hp: 16, dmg: 7, speed: 3.4, w: 0.9, h: 0.7, fly: true },
    zombie: { hp: 55, dmg: 12, speed: 1.9, w: 0.8, h: 1.45, fly: false },
    eye: { hp: 60, dmg: 13, speed: 3.1, w: 1.0, h: 0.9, fly: true },
  }[kind];
}
function spawnEnemy(kind, x, y) {
  const st = enemyStats(kind);
  const e = {
    kind, x, y, vx: 0, vy: 0, w: st.w, h: st.h, hp: st.hp, maxHp: st.hp, dmg: st.dmg,
    fly: st.fly, t: Math.random() * 10, hopT: 0, hurtT: 0, touchCd: 0, face: 1, onGround: false,
    grp: makeEnemyMesh(kind),
  };
  G.enemies.push(e);
  return e;
}
function killEnemy(e) {
  burst(e.x, e.y, 16, e.kind.startsWith('slime') ? [0x4ade80, 0xbbf7d0] : e.kind === 'bat' ? [0x8b7bb8, 0x4a3b5e] : e.kind === 'eye' ? [0xffffff, 0xc0392b] : [0x7da05e, 0x5a6b45], 3.2, 0.55);
  const drops = { slimeG: [['gel', 1], ['gel', 1]], slimeB: [['gel', 2], ['copper', 1]], bat: [['gel', 1]], zombie: [['wood', 1], ['gel', 1]], eye: [['gel', 2], ['heart', 1]] }[e.kind] || [];
  for (const [k, n] of drops.filter(() => Math.random() < 0.75)) spawnDrop(k, e.x + (Math.random() - 0.5), e.y, n);
  scene.remove(e.grp);
  G.stats.kills++;
}
function hurtEnemy(e, dmg, kx, ky, crit) {
  e.hp -= dmg; e.hurtT = 0.12;
  if (!e.fly) { e.vx += kx; e.vy += ky; }
  else { e.vx += kx * 0.4; e.vy += ky * 0.4; }
  dmgNum(e.x, e.y - e.h / 2 - 0.4, String(Math.round(dmg)), crit ? 'crit' : '');
  burst(e.x, e.y, 5, [0xffd27a, 0xffffff], 2.4, 0.3, 6);
  if (e.hp <= 0) killEnemy(e);
}
function hurtPlayer(dmg, fromX) {
  if (player.iframes > 0 || G.state !== 'playing') return;
  player.hp -= dmg; player.iframes = 0.65; player.hurtT = 0.3; player.lastHurt = G.time;
  player.vx += (player.x < fromX ? -1 : 1) * 6; player.vy = -5;
  dmgNum(player.x, player.y - 1.3, '-' + dmg, 'hurt');
  $('hurt-flash').style.opacity = 1;
  setTimeout(() => $('hurt-flash').style.opacity = 0, 140);
  if (settings.shake) G.shake = Math.max(G.shake, 0.35);
  audio.hurt();
  buildHearts();
  if (player.hp <= 0) die();
}
function die() {
  G.stats.deaths++;
  deathsToNight();
  G.state = 'dead';
  document.body.classList.remove('playing');
  $('death-screen').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('dialogue').classList.add('hidden'); G.dlgQueue = null;
  audio.death();
  if (G.boss) { /* boss keeps hunting the corpse dramatically; despawn on respawn */ }
}
function deathsToNight() { /* respawn sets morning */ }
$('btn-respawn').addEventListener('click', () => {
  audio.unlock(); audio.click();
  $('death-screen').classList.add('hidden');
  player.hp = player.maxHp; player.x = G.world.spawnX + 0.5; player.y = G.world.surf[G.world.spawnX] - 2;
  player.vx = player.vy = 0; player.iframes = 1;
  G.day++; setHour(7.6); // dawn
  G.state = 'playing'; document.body.classList.add('playing');
  $('hud').classList.remove('hidden');
  clearEnemies();
  toast(`Day ${G.day} — the vein gives you another chance`);
  fadePulse();
  buildHearts(); saveGame();
});
function clearEnemies() {
  for (const e of G.enemies) scene.remove(e.grp);
  G.enemies = [];
  if (G.boss) { scene.remove(G.boss.grp); G.boss = null; $('boss-wrap').classList.add('hidden'); document.body.classList.remove('bossfight'); musicMode = 'time'; audio.playTrack(isNightHour() ? 'night' : 'day'); }
}

// ---------- projectiles ----------
const projPool = [];
for (let i = 0; i < 40; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: emberGlowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.scale.set(0.85, 0.85, 1); s.visible = false; s.position.z = 0.7; scene.add(s);
  projPool.push(s);
}
let projCursor = 0;
const projMats = {
  ember: new THREE.SpriteMaterial({ map: emberGlowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  magic: new THREE.SpriteMaterial({ map: emberGlowTex, color: 0x9ef2ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  fire: new THREE.SpriteMaterial({ map: fireGlowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
};
function spawnProjectile(x, y, vx, vy, hostile, dmg, col = 'ember') {
  const s = projPool[projCursor]; projCursor = (projCursor + 1) % projPool.length;
  s.material = projMats[col] || projMats.ember;
  s.visible = true;
  G.projectiles.push({ x, y, vx, vy, hostile, dmg, life: 2.4, spr: s });
}
function updateProjectiles(dt) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const p = G.projectiles[i];
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    p.spr.position.set(p.x, -p.y, 0.7);
    if (Math.random() < 0.5) spawnP(p.x, p.y, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, 0.25, 0.13, 0.72, 0.85, 0);
    let dead = p.life <= 0 || isSolidAt(Math.floor(p.x), Math.floor(p.y));
    if (!dead && p.hostile) {
      if (dist2(p.x, p.y, player.x, player.y) < 0.55) { hurtPlayer(p.dmg, p.x); dead = true; }
    } else if (!dead && !p.hostile) {
      for (const e of G.enemies) if (Math.abs(e.x - p.x) < e.w / 2 + 0.3 && Math.abs(e.y - p.y) < e.h / 2 + 0.3) { hurtEnemy(e, p.dmg, p.vx * 0.25, -1.5, false); dead = true; break; }
      if (!dead && G.boss && dist2(p.x, p.y, G.boss.x, G.boss.y) < 4.2) { hurtBoss(p.dmg, Math.sign(p.vx) || 1); dead = true; }
    }
    if (dead) { burst(p.x, p.y, 6, p.hostile ? [0xff8ab0, 0xffc2d9] : [0x67e8f9, 0xa5f3fc], 2, 0.3, 2); p.spr.visible = false; G.projectiles.splice(i, 1); }
  }
}

// ---------- boss: The Umbral Warden ----------
function summonBoss() {
  if (G.boss || G.state !== 'playing') return;
  const bx = clamp(player.x, 6, WORLD_W - 6);
  const groundY = G.world.surf[Math.floor(bx)];
  const grp = makeBossMesh();
  G.boss = {
    x: bx, y: player.y - 2.6, vx: 0, vy: 0, w: 3.4, h: 4.6, hp: 850, maxHp: 850,
    state: 'intro', t: 0, slamX: 0, slamY: 0, burstT: 4, summoned: false, grp, contactCd: 0,
  };
  grp.position.set(G.boss.x, -G.boss.y, 0.2);
  $('boss-wrap').classList.remove('hidden');
  document.body.classList.add('bossfight');
  $('boss-fill').style.width = '100%';
  audio.bossRoar(); audio.summon();
  if (settings.shake) G.shake = 0.7;
  musicSwitch('boss');
  toast('⚠ THE UMBRAL WARDEN AWAKENS ⚠');
  showDialogue(['That sound… the earth remembered its oldest grudge. Warden protocol: arena, platforms, tonic ready. GO.']);
}
function hurtBoss(dmg, dirX) {
  const b = G.boss; if (!b || b.state === 'dying') return;
  b.hp -= dmg;
  dmgNum(b.x + (Math.random() - 0.5) * 2, b.y - 2.6, String(Math.round(dmg)), Math.random() < 0.18 ? 'crit' : '');
  burst(b.x + dirX * 1.6, b.y, 7, [0xa5f3fc, 0xffffff, 0x8a97a8], 3, 0.4, 5);
  $('boss-fill').style.width = clamp(b.hp / b.maxHp * 100, 0, 100) + '%';
  if (b.hp <= 0) bossDie();
}
function bossDie() {
  const b = G.boss; if (!b) return;
  b.state = 'dying'; b.t = 0;
  audio.bossRoar(); audio.slam();
  if (settings.shake) G.shake = 1;
}
function finishBossDeath() {
  const b = G.boss; if (!b) return;
  for (let i = 0; i < 60; i++) burst(b.x + (Math.random() - 0.5) * 3, b.y + (Math.random() - 0.5) * 3, 3, [0xa5f3fc, 0xffd27a, 0xffffff, 0x8a97a8], 5, 0.9, 7);
  scene.remove(b.grp);
  for (let i = 0; i < 3; i++) spawnDrop('heart', b.x + (i - 1) * 0.8, b.y - 2, 1);
  spawnDrop('ember', b.x, b.y - 2, 6);
  G.boss = null;
  $('boss-wrap').classList.add('hidden');
  document.body.classList.remove('bossfight');
  audio.victory();
  musicSwitch('time');
  if (!G.bossDown) {
    G.bossDown = true;
    G.objectiveIdx = Math.min(G.objectiveIdx, 8); // jump to final objective text
    const mins = Math.floor(G.stats.playSec / 60), secs = Math.floor(G.stats.playSec % 60);
    $('victory-stats').innerHTML =
      `The oldest grudge is settled.<br>⏱ ${mins}m ${secs}s in the vein &nbsp;·&nbsp; ⛏ ${G.stats.mined} mined &nbsp;·&nbsp; ⚒ ${G.stats.crafted} crafted<br>☠ ${G.stats.kills} felled &nbsp;·&nbsp; 💀 ${G.stats.deaths} deaths &nbsp;·&nbsp; 📅 Day ${G.day}`;
    G.state = 'victory';
    document.body.classList.remove('playing');
    setTimeout(() => $('victory-screen').classList.remove('hidden'), 900);
    saveGame();
  } else {
    toast('The Warden falls again! Rematch cleared.');
  }
}
$('btn-victory-continue').addEventListener('click', () => {
  $('victory-screen').classList.add('hidden');
  G.state = 'playing'; document.body.classList.add('playing');
  audio.click();
  toast('Free roam — the vein is yours. Summon it again any time.');
});
function updateBoss(dt) {
  const b = G.boss; if (!b) return;
  const u = b.grp.userData;
  b.t += dt;
  const enraged = b.hp < b.maxHp * 0.4;
  const hoverY = player.y - 2.8;
  if (b.state === 'intro') {
    b.y += Math.sin(b.t * 2) * dt * 1.5;
    if (b.t > 1.6) { b.state = 'hover'; b.t = 0; b.burstT = 3; }
  } else if (b.state === 'hover') {
    const tx = clamp(player.x + Math.sin(G.time * 0.5) * 3, 5, WORLD_W - 5);
    b.x = lerp(b.x, tx, 1 - Math.exp(-dt * (enraged ? 1.6 : 1.0)));
    b.y = lerp(b.y, hoverY + Math.sin(G.time * 1.7) * 0.7, 1 - Math.exp(-dt * 2.2));
    // arms idle sway
    if (u.armL) u.armL.rotation.z = Math.sin(G.time * 1.4) * 0.18;
    if (u.armR) u.armR.rotation.z = -Math.sin(G.time * 1.4) * 0.18;
    b.burstT -= dt;
    if (b.burstT <= 0) {
      b.state = 'telegraph'; b.t = 0;
      audio._tone?.(392, 0.3, 'triangle', 0.12, 784);
      if (!audio._tone) audio.summon();
    }
    if (enraged && !b.summoned) {
      b.summoned = true;
      spawnEnemy('slimeB', b.x - 4, b.y); spawnEnemy('bat', b.x + 4, b.y);
      toast('The Warden calls the deep…');
    }
  } else if (b.state === 'telegraph') {
    const k = clamp(b.t / 0.75, 0, 1);
    if (u.armL) u.armL.rotation.z = -1.9 * k;
    if (u.armR) u.armR.rotation.z = 1.9 * k;
    if (u.head) u.head.position.y = 1.85 + 0.5 * k;
    b.x = lerp(b.x, player.x, dt * 1.2);
    if (b.t >= 0.75) {
      b.state = 'slam'; b.t = 0;
      b.slamX = player.x;
      // ground below slam target
      let gy = Math.floor(player.y);
      while (gy < WORLD_H - 2 && !isSolidAt(Math.floor(b.slamX), gy)) gy++;
      b.slamY = gy - 2.4;
      b.vx = (b.slamX - b.x) * 1.4; b.vy = 16;
      audio.bossRoar();
    }
  } else if (b.state === 'slam') {
    const prevY = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (Math.random() < 0.6) spawnP(b.x, b.y + 2, (Math.random() - 0.5) * 2, 3, 0.4, 0.4, 0.9, 1, 4);
    const hitGround = b.y >= b.slamY || isSolidAt(Math.floor(b.x), Math.floor(b.y + 2.3));
    if (hitGround) {
      b.y = Math.min(b.y, b.slamY + 0.4);
      audio.slam();
      if (settings.shake) G.shake = 0.85;
      burst(b.x, b.y + 2.2, 26, [0x8a97a8, 0xa5f3fc, 0x6e4856], 4.5, 0.6, 12);
      const dToPlayer = Math.abs(player.x - b.x);
      if (dToPlayer < 4.6 && Math.abs(player.y - b.y) < 4) hurtPlayer(18, b.x);
      // radial ember burst on landing
      for (let i = 0; i < (enraged ? 16 : 12); i++) {
        const a = (i / (enraged ? 16 : 12)) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
        spawnProjectile(b.x, b.y + 0.5, Math.cos(a) * 5.2, Math.sin(a) * 5.2 - 0.5, true, 12);
      }
      if (u.armL) u.armL.rotation.z = 0.4; if (u.armR) u.armR.rotation.z = -0.4;
      b.state = 'recover'; b.t = 0; b.burstT = enraged ? 2.2 : 3.4;
    }
    void prevY;
  } else if (b.state === 'recover') {
    if (b.t > 0.9) { b.state = 'hover'; b.t = 0; }
  } else if (b.state === 'dying') {
    b.grp.rotation.z = Math.sin(b.t * 30) * 0.02 * (1 - b.t);
    b.y -= dt * 1.2;
    if (Math.random() < 0.7) burst(b.x + (Math.random() - 0.5) * 3, b.y + (Math.random() - 0.5) * 3, 2, [0xa5f3fc, 0xffd27a], 3, 0.5, 3);
    if (b.t > 1.4) { b.grp.rotation.z = 0; finishBossDeath(); return; }
  }
  // contact damage
  b.contactCd -= dt;
  if (b.state !== 'dying' && b.contactCd <= 0 && Math.abs(player.x - b.x) < 2.2 && Math.abs(player.y - b.y) < 2.8) {
    hurtPlayer(16, b.x); b.contactCd = 0.8;
  }
  b.grp.position.set(b.x, -b.y, 0.2);
  if (u.core) { const s = 3.1 + Math.sin(G.time * 5) * 0.35 + (b.state === 'telegraph' ? 1.1 : 0); u.core.scale.set(s, s, 1); }
  if (u.head && b.state !== 'telegraph') u.head.position.y = 1.85 + Math.sin(G.time * 1.8) * 0.08;
}

// ---------- spawning ----------
function isNightHour() { const h = (G.clockSec / 3600) % 24; return h >= 19 || h < 5.5; }
function spawnDirector(dt) {
  G.spawnTimer -= dt;
  if (G.spawnTimer > 0) return;
  G.spawnTimer = 0.7;
  if (G.state !== 'playing' || G.enemies.length >= 13) return;
  const px = player.x, py = player.y;
  const underground = py > (G.world.surf[clamp(Math.floor(px), 0, WORLD_W - 1)] + 9);
  const night = isNightHour();
  const ang = Math.random() * Math.PI * 2;
  const d = 15 + Math.random() * 8;
  const sx = Math.floor(px + Math.cos(ang) * d), sy = Math.floor(py + Math.sin(ang) * d * 0.5);
  if (sx < 3 || sx >= WORLD_W - 3 || sy < 3 || sy >= WORLD_H - 3) return;
  const surfaceNear = G.world.surf[sx];
  if (underground) {
    const r = Math.random();
    if (r < 0.45 && wAt(sx, sy) === TILE.AIR && SOLID.has(wAt(sx, sy + 2)) && wAt(sx, sy + 1) === TILE.AIR) spawnEnemy(Math.random() < 0.5 ? 'slimeB' : 'bat', sx + 0.5, sy);
    else if (r < 0.6 && wAt(sx, sy) === TILE.AIR) spawnEnemy('bat', sx + 0.5, sy);
  } else if (night) {
    const r = Math.random();
    if (r < 0.45) {
      const gy = surfaceNear;
      if (isSolidAt(sx, gy) && wAt(sx, gy - 1) === TILE.AIR && wAt(sx, gy - 2) === TILE.AIR) spawnEnemy('zombie', sx + 0.5, gy - 1);
    } else if (r < 0.8 && wAt(sx, sy) === TILE.AIR && sy < surfaceNear) spawnEnemy('eye', sx + 0.5, sy);
    else if (isSolidAt(sx, surfaceNear) && wAt(sx, surfaceNear - 1) === TILE.AIR && wAt(sx, surfaceNear - 2) === TILE.AIR) spawnEnemy('slimeG', sx + 0.5, surfaceNear - 1);
  } else {
    if (isSolidAt(sx, surfaceNear) && wAt(sx, surfaceNear - 1) === TILE.AIR && wAt(sx, surfaceNear - 2) === TILE.AIR && Math.abs(sx - px) > 10) spawnEnemy('slimeG', sx + 0.5, surfaceNear - 1);
  }
}

// ---------- enemy update ----------
function updateEnemies(dt) {
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    e.t += dt; e.hurtT -= dt; e.touchCd -= dt;
    const dx = player.x - e.x, dy = player.y - e.y;
    const distP = Math.hypot(dx, dy);
    if (distP > 55) { scene.remove(e.grp); G.enemies.splice(i, 1); continue; }
    const body = e.grp.userData.body;
    if (e.fly) {
      const home = Math.abs(dx) < 17 && Math.abs(dy) < 13;
      const tx = home ? player.x : e.x + Math.sin(e.t * 0.7) * 2;
      const ty = home ? player.y - 0.5 : e.y + Math.cos(e.t * 1.3) * 0.5;
      const sp = e.kind === 'eye' ? 3.0 : 3.6;
      e.vx = lerp(e.vx, clamp(tx - e.x, -1, 1) * sp, dt * 2.5);
      e.vy = lerp(e.vy, clamp(ty - e.y, -1, 1) * sp * 0.8 + Math.sin(e.t * 6) * 0.8, dt * 2.5);
      e.x += e.vx * dt; e.y += e.vy * dt;
      e.face = dx >= 0 ? 1 : -1;
      e.grp.scale.x = e.face;
      if (body) body.userData.setFrame(Math.floor(e.t * 8) % 2);
      // avoid tile clip: push out if solid overlap
      if (isSolidAt(Math.floor(e.x), Math.floor(e.y))) { e.y -= dt * 3; e.vy = -1; }
    } else {
      const chasing = distP < 16;
      e.vy += 26 * dt; if (e.vy > 15) e.vy = 15;
      if (e.kind.startsWith('slime')) {
        e.hopT -= dt;
        if (e.onGround && e.hopT <= 0) {
          e.hopT = 0.5 + Math.random() * 0.7;
          const dir = chasing ? Math.sign(dx) || 1 : (Math.random() < 0.5 ? -1 : 1);
          e.vx = dir * (2.4 + Math.random() * 1.4);
          e.vy = -(6.5 + Math.random() * 2.5);
        }
        if (e.onGround) e.vx *= 0.7;
        if (body) { body.userData.setFrame(e.onGround ? 1 : 0); body.scale.y = e.onGround ? 0.82 : 1.08; }
      } else { // zombie walk + step-up
        const want = chasing ? Math.sign(dx) : Math.sin(e.t * 0.4) > 0 ? 1 : -1;
        e.face = want;
        e.vx = lerp(e.vx, want * 1.9, dt * 6);
        if (body) body.userData.setFrame(Math.floor(e.t * 4) % 2);
      }
      const beforeX = e.x;
      const hitWall = moveEntity(e, dt);
      if (hitWall && e.onGround && !e.kind.startsWith('slime')) e.vy = -7.5; // step up
      if (hitWall && Math.abs(beforeX - e.x) < 0.01) e.vx *= -0.4;
    }
    // lava hurts enemies too
    if (inFluid(e) === 'lava') { e.hp -= 30 * dt; if (e.hp <= 0) { killEnemy(e); G.enemies.splice(i, 1); continue; } }
    // contact
    if (e.touchCd <= 0 && Math.abs(player.x - e.x) < (player.w + e.w) / 2 + 0.15 && Math.abs(player.y - e.y) < (player.h + e.h) / 2) {
      hurtPlayer(e.dmg, e.x); e.touchCd = 0.9;
    }
    e.grp.position.set(e.x, -e.y, 0.25);
    const flash = e.hurtT > 0;
    if (body && body.material.color) body.material.color.setRGB(flash ? 2.2 : 1, flash ? 0.7 : 1, flash ? 0.7 : 1);
    if (e.kind.startsWith('slime') && body) body.position.y = 0.05; // squash via scale above
  }
}

// ---------- player update ----------
function aimAngle() {
  const dx = input.mouseWorld.x - player.x, dy = input.mouseWorld.y - player.y;
  return Math.atan2(-dy, dx); // world y up is -tileY? our world y grows downwards; three y up = -tileY handled by camera flip below
}
// NOTE on coordinates: tile coords (x right, y DOWN). Three scene uses y UP.
// We render tiles at threeY = -tileY. Entities likewise: group.position.set(x, -y).
// aimAngle above therefore computed in three-space from screenToWorld (three). Convert: aimTile = {x: mw.x, y: -mw.y}

function getAimTile() {
  // input.mouseWorld is THREE world coords (x right, y up). Convert to tile coords.
  return { x: input.mouseWorld.x, y: -input.mouseWorld.y };
}
function getAimPoint() {
  if (input.aimTouch || input.gp?.aim) return getAimTile();
  if (document.body.classList.contains('touch')) {
    // facing-point aim for mobile when no stick
    return { x: player.x + player.face * 3.2, y: player.y - 0.3 };
  }
  return getAimTile();
}

function updatePlayer(dt) {
  const k = input.keys;
  let dir = 0;
  if (k.has('a') || k.has('arrowleft') || input.left) dir -= 1;
  if (k.has('d') || k.has('arrowright') || input.right) dir += 1;
  if (input.gp && input.gp.move) dir = Math.sign(input.gp.move);
  input.jumpHeld = input.jumpHeld || k.has(' ') || k.has('w') || k.has('arrowup');
  const fluid = inFluid(player);
  player.inWater = fluid === 'water';
  if (fluid === 'lava') { hurtPlayer(8, player.x + 1); player.vy = Math.min(player.vy, -6); }

  const accel = player.onGround ? 60 : 38;
  const maxSp = player.inWater ? 2.6 : 4.9;
  if (dir !== 0) {
    player.vx += dir * accel * dt;
    player.vx = clamp(player.vx, -maxSp, maxSp);
    player.face = dir;
  } else {
    const fr = player.onGround ? 10 : 1.2;
    player.vx -= player.vx * Math.min(1, fr * dt);
    if (Math.abs(player.vx) < 0.05) player.vx = 0;
  }
  if (player.inWater) player.vy *= Math.exp(-2.2 * dt);
  else player.vy = Math.min(player.vy + 26 * dt, 15.5);

  if (player.onGround) player.coyote = 0.09; else player.coyote -= dt;
  if (input.jumpPressed) { player.jumpBuf = 0.12; input.jumpPressed = false; } else player.jumpBuf -= dt;
  if (player.jumpBuf > 0 && (player.onGround || player.coyote > 0)) {
    player.vy = player.inWater ? -4.2 : -13.4; // ~3.4-tile jump: clears smoothed slopes
    player.onGround = false; player.coyote = 0; player.jumpBuf = 0;
    audio.jump();
    burst(player.x, player.y + player.h / 2, 4, [0xcbb59a], 1.2, 0.3, 4);
  }
  if (player.inWater && input.jumpHeld) player.vy = lerp(player.vy, -3.4, dt * 8);

  const wasAir = !player.onGround, fallV = player.vy;
  moveEntity(player, dt);
  if (player.onGround && wasAir && fallV > 6) { audio.land(); burst(player.x, player.y + player.h / 2, 6, [0xcbb59a, 0x8a6844], 1.6, 0.35, 6); }

  player.iframes = Math.max(0, player.iframes - dt);
  player.hurtT = Math.max(0, player.hurtT - dt);
  // gentle regen after calm
  if (G.time - player.lastHurt > 6 && player.hp > 0 && player.hp < player.maxHp) {
    player.hp = Math.min(player.maxHp, player.hp + dt * 1.6);
    buildHearts();
  }
  player.animT += dt * (Math.abs(player.vx) > 0.4 && player.onGround ? Math.abs(player.vx) * 1.9 : 1);

  // animation
  const aiming = getAimPoint();
  const adx = aiming.x - player.x;
  const frame = !player.onGround ? 3 : Math.abs(player.vx) > 0.6 ? (Math.floor(player.animT * 2.4) % 2 === 0 ? 1 : 2) : 0;
  playerBody.userData.setFrame(player.hurtT > 0 ? 4 : frame);
  playerGroup.scale.x = player.face;
  playerBody.scale.y = player.onGround && Math.abs(player.vx) < 0.3 ? 1 + Math.sin(G.time * 2.2) * 0.02 : 1;
  // blink during iframes
  playerGroup.visible = !(player.iframes > 0 && Math.floor(G.time * 14) % 2 === 0);

  // tool aim + swing
  G.swingCd -= dt; G.placeCd -= dt;
  const slot = slotDefs()[G.sel - 1];
  const aimA = Math.atan2(-(aiming.y - player.y), aiming.x - player.x); // three-space angle (y up)
  let toolRot = aimA - Math.PI / 4;
  if (player.face < 0) toolRot = Math.PI - aimA + Math.PI / 4;
  if (G.swingT >= 0) {
    const t = G.swingT / (ITEM_DEFS[G.tools.sword].swing || 0.4);
    const sweep = lerp(-1.5, 1.5, clamp(t, 0, 1));
    toolRot += (player.face >= 0 ? -sweep : sweep);
    G.swingT += dt;
    if (G.swingT > (ITEM_DEFS[G.tools.sword].swing || 0.4)) G.swingT = -1;
  }
  toolSprite.rotation.z = toolRot;
  toolSprite.visible = (slot.kind === 'pick' || slot.kind === 'sword' || slot.kind === 'axe');
  if (slot.kind === 'sword' && G.swingT < 0) toolSprite.rotation.z = aimA - 0.7 * player.face;

  // interact with Wren
  $('interact-prompt').classList.toggle('hidden', !(dist2(player.x, player.y, wren.x, wren.y) < 9 && G.state === 'playing' && !G.paused && !G.dlgQueue));
  if (dist2(player.x, player.y, wren.x, wren.y) < 9) $('interact-prompt').innerHTML = document.body.classList.contains('touch') ? 'TAP USE — TALK TO WREN' : '<kbd>E</kbd> Talk to Wren';
  if (input.interactPressed) {
    input.interactPressed = false;
    if (dist2(player.x, player.y, wren.x, wren.y) < 9 && !G.dlgQueue) talkToWren();
  }

  // ---- actions ----
  const aim = getAimPoint();
  const reach = 5.6;
  const inReach = dist2(aim.x, aim.y, player.x, player.y) <= reach * reach;
  let tx = Math.floor(aim.x), ty = Math.floor(aim.y);
  // fluid pass-through: aim at column solid below
  let tAt = wAt(tx, ty);
  if ((tAt === TILE.WATER || tAt === TILE.LAVA) && inReach) {
    for (let yy = ty; yy < Math.min(ty + 4, WORLD_H); yy++) { const tt = wAt(tx, yy); if (SOLID.has(tt)) { ty = yy; tAt = tt; break; } }
  }

  // mining / attacking
  const miningSlot = slot.kind === 'pick' || slot.kind === 'axe';
  G.mineShown = null;
  if (input.useHeld && inReach && G.swingCd <= 0) {
    if (slot.kind === 'sword') doSwing(aim);
    else if (miningSlot) doMineStep(tx, ty, tAt, dt, slot);
    else if (slot.kind === 'block') { doPlace(tx, ty, dt); }
    else if (slot.kind === 'torch') { doPlaceTorch(tx, ty); }
    else if (slot.kind === 'bench') { doPlaceBench(tx, ty); }
  } else if (!input.useHeld) {
    G.mineProg = 0; G.mineTarget = null;
  }
  // RMB / PLACE button = place selected placeable (or last block slot memory)
  if (input.placeHeld) {
    if (slot.kind === 'block') doPlace(tx, ty, dt);
    else if (slot.kind === 'torch') doPlaceTorch(tx, ty);
    else if (slot.kind === 'bench') doPlaceBench(tx, ty);
    else {
      // place currently-selected block memory: use slot 4 (dirt) if available else hint once
      if (!G.flags.placeHinted) { G.flags.placeHinted = true; toast('Select a block (4–8) then hold RMB to place'); }
    }
  }
  // highlight
  const showHL = inReach && G.state === 'playing' && !G.paused &&
    (SOLID.has(tAt) || tAt === TILE.LEAF || tAt === TILE.WATER || tAt === TILE.AIR);
  highlight.visible = !!showHL;
  if (showHL) {
    const isCrack = G.mineShown;
    highlight.position.set(tx + 0.5, -(ty + 0.5), 0.5);
    highlight.material.opacity = 0.75 + Math.sin(G.time * 6) * 0.2;
    void isCrack;
  }
}

function doSwing(aim) {
  const sword = currentTool('sword');
  G.swingT = 0; G.swingCd = sword.swing;
  if (sword.magic) { audio.swingMagic(); } else audio.swing();
  const aimA = Math.atan2(aim.y - player.y, aim.x - player.x); // tile-space (y down)
  const hitAny = (x, y, r) => Math.hypot(x - player.x, y - player.y) < r;
  const inArc = (x, y) => {
    const a = Math.atan2(y - player.y, x - player.x);
    let d = Math.abs(a - aimA); while (d > Math.PI) d = Math.abs(d - Math.PI * 2);
    return d < 1.15;
  };
  let hitSomething = false;
  for (const e of [...G.enemies]) {
    if (hitAny(e.x, e.y, 2.4) && inArc(e.x, e.y)) {
      const crit = Math.random() < 0.15;
      hurtEnemy(e, sword.dmg * (crit ? 1.7 : 1) * (0.9 + Math.random() * 0.2), player.face * 4, -3, crit);
      hitSomething = true;
    }
  }
  if (G.boss && G.boss.state !== 'dying' && hitAny(G.boss.x, G.boss.y, 3.4) && inArc(G.boss.x, G.boss.y)) {
    hurtBoss(sword.dmg * (0.9 + Math.random() * 0.2), player.face); hitSomething = true;
  }
  if (sword.magic) {
    const a = aimA;
    spawnProjectile(player.x + Math.cos(a) * 0.8, player.y + Math.sin(a) * 0.8 - 0.1, Math.cos(a) * 11, Math.sin(a) * 11, false, sword.dmg * 0.8, 'magic');
  }
  if (hitSomething) audio.hitFlesh();
}

function doMineStep(tx, ty, tAt, dt, slot) {
  // torch removal takes priority when aiming at a torch cell with air behind
  if (G.torches.has(torchKey(tx, ty)) && tAt === TILE.AIR) {
    removeTorch(tx, ty); G.inv.items.torchItm++;
    popDropDirect('torchItm'); audio.pickup(); G.invDirty = true; G.placeCd = 0.18; return;
  }
  if (!HARDNESS[tAt] || UNBREAKABLE(tAt, ty, WORLD_H)) { G.mineProg = 0; return; }
  const key = tx + ',' + ty;
  if (G.mineTarget !== key) { G.mineTarget = key; G.mineProg = 0; }
  const toolDef = ITEM_DEFS[slot.item];
  let mult = toolDef.speed || 1;
  const isStoneFam = [TILE.STONE, TILE.DEEP, TILE.COPPER, TILE.EMBER, TILE.BRICK].includes(tAt);
  const isWoodFam = [TILE.LOG, TILE.PLANK, TILE.LEAF].includes(tAt);
  if (slot.kind === 'axe' && isWoodFam) mult *= 1.5;
  if (slot.kind === 'pick' && isStoneFam) mult *= 1.3;
  if (slot.kind === 'axe' && isStoneFam) mult *= 0.3;
  const req = REQ_TIER[tAt] || 1;
  const tierOk = (toolDef.tier || 1) >= req;
  if (!tierOk) mult *= 0.22;
  G.mineProg += dt * mult;
  G.mineShown = { x: tx, y: ty, prog: G.mineProg / HARDNESS[tAt] };
  // hit feedback ticks
  G.mineTickT = (G.mineTickT || 0) - dt;
  if (G.mineTickT <= 0) {
    G.mineTickT = 0.16 / Math.max(0.4, mult);
    audio.mineHit(isStoneFam ? 'stone' : isWoodFam ? 'wood' : 'dirt');
    burst(tx + 0.5, ty + 0.5, 3, isStoneFam ? [0x8a909e] : isWoodFam ? [0xa67c4e] : [0x8a6844], 1.6, 0.35, 10);
    if (!tierOk && Math.random() < 0.4) dmgNum(tx + 0.5, ty, 'clink!', '');
  }
  // swing tool animation while mining
  if (G.swingT < 0) { G.swingT = 0; G.swingCd = 0; }
  if (G.mineProg >= HARDNESS[tAt]) {
    breakTile(tx, ty, tAt);
    G.mineProg = 0; G.mineTarget = null; G.mineShown = null;
  }
}
function popDropDirect(kind) { /* torch pickup already counted; tiny sparkle */ burst(player.x, player.y, 4, [0xffc95e], 1.4, 0.3, 2); }

function treeAt(x, y) {
  if (!G.world) return null;
  return G.world.trees.find(tr => tr.x === x && y >= tr.baseY - tr.h - 2 && y < tr.baseY) || null;
}
function breakTile(tx, ty, tAt) {
  const swingSnd = tAt === TILE.LOG || tAt === TILE.PLANK;
  // tree felling
  const tree = treeAt(tx, ty);
  if (tree && tAt === TILE.LOG) {
    fellTree(tree, tx, ty);
    G.stats.mined++;
    return;
  }
  setTile(tx, ty, TILE.AIR);
  G.torches.delete(torchKey(tx, ty));
  const cols = { [TILE.COPPER]: [0xe07b3f, 0xffb35c], [TILE.EMBER]: [0x22b8d8, 0xa5f3fc], [TILE.LOG]: [0xa67c4e, 0x7a5636], [TILE.LEAF]: [0x57b75e, 0x2e6b34] };
  burst(tx + 0.5, ty + 0.5, 12, cols[tAt] || [0x8a6844, 0xcbb59a], 2.6, 0.5, 12);
  audio.breakBlock(swingSnd ? 'wood' : 'stone');
  G.stats.mined++;
  if (tAt === TILE.BENCH) { G.inv.items.benchItm++; G.invDirty = true; }
  else if (tAt === TILE.LEAF) { if (Math.random() < 0.12) spawnDrop('gel', tx + 0.5, ty + 0.5, 1); }
  else { const dm = DROP_MAP[tAt]; if (dm) spawnDrop(dm[0], tx + 0.5, ty + 0.5, dm[1]); }
}
function fellTree(tree, hitX, hitY) {
  let wood = 0;
  for (let y = tree.baseY - tree.h - 2; y < tree.baseY; y++) {
    for (let x = tree.x - 2; x <= tree.x + 2; x++) {
      const t = wAt(x, y);
      if ((t === TILE.LOG && x === tree.x) || t === TILE.LEAF) {
        setTile(x, y, TILE.AIR);
        if (t === TILE.LOG) wood++;
        if (Math.random() < 0.3) burst(x + 0.5, y + 0.5, 3, [0x57b75e, 0x2e6b34, 0xa67c4e], 1.8, 0.5, 8);
      }
    }
  }
  burst(hitX + 0.5, hitY + 0.5, 16, [0xa67c4e, 0x7a5636], 3, 0.5, 12);
  audio.breakBlock('wood');
  spawnDrop('wood', tree.x + 0.5, tree.baseY - 2, Math.max(2, wood));
}

function canPlaceAt(tx, ty) {
  if (tx < 1 || tx >= WORLD_W - 1 || ty < 1 || ty >= WORLD_H - 1) return false;
  const t = wAt(tx, ty);
  if (t !== TILE.AIR && t !== TILE.WATER) return false;
  // not inside player
  if (tx + 1 > player.x - player.w / 2 && tx < player.x + player.w / 2 && ty + 1 > player.y - player.h / 2 && ty < player.y + player.h / 2) return false;
  return true;
}
function hasNeighbor(tx, ty) {
  return isSolidAt(tx - 1, ty) || isSolidAt(tx + 1, ty) || isSolidAt(tx, ty - 1) || isSolidAt(tx, ty + 1) || G.torches.has(torchKey(tx, ty));
}
function doPlace(tx, ty, dt) {
  if (G.placeCd > 0) return;
  const slot = slotDefs()[G.sel - 1];
  const res = slot.res;
  if ((G.inv.res[res] || 0) <= 0) { if (!G.placeHintT || G.time - G.placeHintT > 1.2) { G.placeHintT = G.time; audio.denied(); } return; }
  if (!canPlaceAt(tx, ty) || !hasNeighbor(tx, ty)) return;
  const wasTorch = G.torches.delete(torchKey(tx, ty));
  if (wasTorch) G.inv.items.torchItm++;
  setTile(tx, ty, ITEM_DEFS[slot.item].tile);
  G.inv.res[res]--;
  G.placeCd = 0.17; G.invDirty = true;
  audio.place();
  burst(tx + 0.5, ty + 0.5, 4, [0xcbb59a], 1.2, 0.25, 6);
}
function doPlaceTorch(tx, ty) {
  if (G.placeCd > 0) return;
  if ((G.inv.items.torchItm || 0) <= 0) { if (!G.placeHintT || G.time - G.placeHintT > 1.2) { G.placeHintT = G.time; audio.denied(); toast('No torches — craft them (TAB): 1 wood + 1 gel'); } return; }
  const t = wAt(tx, ty);
  if (t !== TILE.AIR && t !== TILE.WATER) return;
  if (!(isSolidAt(tx - 1, ty) || isSolidAt(tx + 1, ty) || isSolidAt(tx, ty + 1) || isSolidAt(tx, ty - 1))) return;
  if (G.torches.has(torchKey(tx, ty))) return;
  addTorch(tx, ty);
  G.inv.items.torchItm--;
  G.placeCd = 0.17; G.invDirty = true;
  audio.place();
  burst(tx + 0.5, ty + 0.3, 6, [0xffc95e, 0xff8a2a], 1.4, 0.4, -3);
}
function doPlaceBench(tx, ty) {
  if (G.placeCd > 0) return;
  if ((G.inv.items.benchItm || 0) <= 0) { audio.denied(); return; }
  if (!canPlaceAt(tx, ty)) return;
  // bench needs floor
  if (!isSolidAt(tx, ty + 1)) { toast('Workbench needs solid ground under it'); return; }
  setTile(tx, ty, TILE.BENCH);
  G.inv.items.benchItm--;
  G.flags.benchPlaced = true;
  G.placeCd = 0.2; G.invDirty = true;
  audio.craft();
  toast('Workbench placed — stand near it to craft!');
}

// ---------- time & sky ----------
function setHour(h) {
  let dayInc = 0;
  const cur = (G.clockSec / 3600) % 24;
  let target = G.clockSec - cur * 3600 + h * 3600;
  if (target < G.clockSec) target += 24 * 3600;
  // count days crossed in seconds added
  G.clockSec = target;
  G.day = 1 + Math.floor(G.clockSec / 86400) - Math.floor(8 * 3600 / 86400);
  void dayInc;
}
function dayInfo() {
  const hour = (G.clockSec / 3600) % 24;
  // daylight: smooth ramp 5.5-7.5 up, 17.5-19.5 down
  const up = clamp((hour - 5.5) / 2, 0, 1);
  const down = clamp((19.5 - hour) / 2, 0, 1);
  let daylight = Math.min(up, down);
  daylight = daylight * daylight * (3 - 2 * daylight);
  const gauss = (m, s) => Math.exp(-((hour - m) * (hour - m)) / (2 * s * s));
  const dusk = Math.max(gauss(6.9, 0.55), gauss(18.1, 0.55));
  const night = 1 - daylight;
  return { hour, daylight, dusk: clamp(dusk, 0, 1), night };
}
const SKY_DAY_TOP = new THREE.Color('#5aa9e6'), SKY_DAY_BOT = new THREE.Color('#bfe6f5');
const SKY_NIGHT_TOP = new THREE.Color('#070b22'), SKY_NIGHT_BOT = new THREE.Color('#1b2450');
const SKY_DUSK_TOP = new THREE.Color('#3a2a5e'), SKY_DUSK_BOT = new THREE.Color('#ff9a5c');
let lastSkyKey = -1;
function updateSky() {
  const { hour, daylight, dusk, night } = dayInfo();
  const key = Math.floor(G.clockSec / 20);
  // background base (also used under tiles)
  const top = SKY_NIGHT_TOP.clone().lerp(SKY_DAY_TOP, daylight).lerp(SKY_DUSK_TOP, dusk * 0.7);
  const bot = SKY_NIGHT_BOT.clone().lerp(SKY_DAY_BOT, daylight).lerp(SKY_DUSK_BOT, dusk * 0.85);
  // depth fade underground
  const depthBelow = player.y - (G.world ? G.world.surf[clamp(Math.floor(player.x), 0, WORLD_W - 1)] : 0);
  const bgFade = G.state === 'title' ? 0 : clamp(depthBelow / 26, 0, 1);
  const bg = bot.clone().lerp(new THREE.Color('#06050d'), bgFade * 0.92);
  scene.background.copy(bg);
  hillsFar.material.opacity = 0.95 * (1 - bgFade) * (0.45 + daylight * 0.55);
  hillsMid.material.opacity = 1 * (1 - bgFade) * (0.5 + daylight * 0.5);
  const hillTint = new THREE.Color('#ffffff').multiplyScalar(0.38 + daylight * 0.62).lerp(new THREE.Color('#ffb98a'), dusk * 0.25);
  hillsFar.material.color.copy(hillTint); hillsMid.material.color.copy(hillTint);
  starPoints.material.opacity = night * (1 - bgFade) * 0.95;
  starPoints.position.set(G.cam.x, camera.position.y - 3, 0);
  // sun / moon arcs (three-space y up; tileY down → threeY = -tileY)
  const viewW = (camera.right - camera.left), viewH = (camera.top - camera.bottom);
  const sunA = ((hour - 6) / 12) * Math.PI; // 6h east horizon → 18h west
  const sunUp = hour > 5.2 && hour < 18.8;
  sun.visible = sunUp;
  sun.position.set(G.cam.x + Math.cos(sunA) * viewW * 0.42, -G.cam.y + Math.sin(Math.max(0, sunA)) * viewH * 0.36 + 4, -25);
  const moonA = (((hour + 24 - 18) % 24) / 12) * Math.PI;
  const moonUp = !sunUp;
  moon.visible = moonUp;
  moon.position.set(G.cam.x + Math.cos(moonA) * viewW * 0.42, -G.cam.y + Math.sin(clamp(moonA, 0, Math.PI)) * viewH * 0.34 + 4, -25);
  // clouds tint
  for (const c of clouds) c.material.color.setRGB(0.3 + daylight * 0.7, 0.32 + daylight * 0.68, 0.45 + daylight * 0.55).lerp(new THREE.Color('#ff9a5c'), dusk * 0.3);
  if (key !== lastSkyKey) {
    lastSkyKey = key;
    const g = skyCanvas.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#' + top.getHexString());
    grad.addColorStop(1, '#' + bot.getHexString());
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    skyTex.needsUpdate = true;
  }
  // clock UI
  const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
  const txt = `Day ${G.day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  if ($('clock-text').textContent !== txt) $('clock-text').textContent = txt;
  const isNight = isNightHour();
  $('clock-icon').style.opacity = 1;
  $('clock-sun').setAttribute('fill', isNight ? '#aebfe8' : '#ffd27a');
  $('clock-rays').setAttribute('stroke', isNight ? '#aebfe8' : '#ffd27a');
  $('clock-rays').style.opacity = isNight ? 0.25 : 1;
  const dm = $('depth-meter');
  if (depthBelow > 4 && G.state === 'playing') { dm.classList.remove('hidden'); dm.textContent = `DEPTH ${Math.round(depthBelow * 2)}m`; }
  else dm.classList.add('hidden');
  return { daylight, dusk, night, bgFade };
}

// ---------- tile rendering ----------
function computeLight(x, y, lights, dayL) {
  const surfY = G.world.surf[clamp(x, 0, WORLD_W - 1)];
  let skyAmt;
  if (y <= surfY + 1) skyAmt = 0.16 + dayL.daylight * 0.9;
  else skyAmt = (0.03 + dayL.daylight * 0.85) * clamp(1 - (y - surfY) / 34, 0, 1) + 0.018;
  // base tint: day warm white, night cool blue
  let r = skyAmt * lerp(0.42, 1.05, dayL.daylight);
  let g2 = skyAmt * lerp(0.5, 1.02, dayL.daylight);
  let b = skyAmt * lerp(0.85, 0.98, dayL.daylight);
  // dusk warmth on surface
  if (y <= surfY + 2 && dayL.dusk > 0) { r += skyAmt * dayL.dusk * 0.35; g2 += skyAmt * dayL.dusk * 0.08; }
  for (let i = 0; i < lights.length; i++) {
    const L = lights[i];
    const dx = x + 0.5 - L.x, dy = y + 0.5 - L.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > L.r * L.r) continue;
    const d = Math.sqrt(d2);
    let f = 1 - d / L.r; f *= f;
    const inten = L.i * f * L.flick;
    r += L.c[0] * inten; g2 += L.c[1] * inten; b += L.c[2] * inten;
  }
  return [clamp(r, 0, 1.25), clamp(g2, 0, 1.25), clamp(b, 0, 1.25)];
}

let viewW = 30, viewH = 15;
function renderTiles(dayL) {
  for (const m of tileMeshes) m.userData.mat.uniforms.uTime.value = G.time;
  if (!G.world) return;
  const camX = G.cam.x, camY = G.cam.y;
  const x0 = Math.max(0, Math.floor(camX - viewW / 2 - 1)), x1 = Math.min(WORLD_W - 1, Math.floor(camX + viewW / 2 + 1));
  const y0 = Math.max(0, Math.floor(camY - viewH / 2 - 1)), y1 = Math.min(WORLD_H - 1, Math.floor(camY + viewH / 2 + 1));

  // visible lights
  const lights = [];
  const flick = (x, y) => 0.88 + 0.1 * Math.sin(G.time * 11 + hash2(x, y) * 20) + 0.05 * Math.sin(G.time * 23 + x);
  let ti = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (G.torches.has(torchKey(x, y))) {
      lights.push({ x: x + 0.5, y: y + 0.3, r: 6.2, i: 1.5, c: [1.0, 0.62, 0.3], flick: flick(x, y) });
      if (ti < torchPool.length) {
        const tp = torchPool[ti++];
        tp.s.visible = true; tp.s.position.set(x + 0.5, -(y + 0.55), 0.35);
        tp.s.userData.setFrame(Math.floor(G.time * 7 + hash2(x, y) * 4) % 2);
        const fs = 0.96 + 0.08 * Math.sin(G.time * 13 + x * 3 + y);
        tp.s.scale.set(fs, fs, 1);
        tp.gl.visible = true; tp.gl.position.set(x + 0.5, -(y + 0.45), 0.34);
        const gs = 2.4 + 0.35 * Math.sin(G.time * 9 + y * 2);
        tp.gl.scale.set(gs, gs, 1);
      }
    }
    const t = G.world.tiles[y * WORLD_W + x];
    if (t === TILE.EMBER) lights.push({ x: x + 0.5, y: y + 0.5, r: 2.8, i: 0.8, c: [0.25, 0.85, 1.0], flick: 0.9 + 0.1 * Math.sin(G.time * 3 + x) });
    else if (t === TILE.LAVA) lights.push({ x: x + 0.5, y: y + 0.5, r: 3.6, i: 1.1, c: [1.0, 0.45, 0.15], flick: 0.92 + 0.08 * Math.sin(G.time * 5 + x) });
  }
  for (; ti < torchPool.length; ti++) { torchPool[ti].s.visible = false; torchPool[ti].gl.visible = false; }
  if (lights.length > 56) lights.length = 56;
  lights.push({ x: player.x, y: player.y - 0.3, r: 4.6, i: 0.55, c: [1.0, 0.72, 0.42], flick: flick(Math.floor(player.x), Math.floor(player.y)) });
  if (G.boss && G.boss.state !== 'dying') lights.push({ x: G.boss.x, y: G.boss.y, r: 7, i: 0.9, c: [0.25, 0.8, 1.0], flick: 0.9 + 0.15 * Math.sin(G.time * 4) });

  const mode = G.viewMode;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = G.world.tiles[y * WORLD_W + x];
      if (t !== TILE.AIR) {
        const cells = TILE_CELLS[t]; if (!cells) continue;
        const cellIdx = cells[Math.floor(hash2(x, y) * cells.length) % cells.length];
        const [r, g, b] = computeLight(x, y, lights, dayL);
        const depth01 = clamp((y - G.world.surf[x]) / 90, 0, 1);
        if (t === TILE.WATER) pushInstance(fluidMesh, x + 0.5, -y - 0.5, cellIdx, r, g, b, 0.85, depth01);
        else if (t === TILE.LAVA) pushInstance(fluidMesh, x + 0.5, -y - 0.5, cellIdx, r, g, b, 0.98, depth01);
        else pushInstance(tileMeshOpaque, x + 0.5, -y - 0.5, cellIdx, r, g, b, 1, depth01);
      } else {
        // backwall underground
        const surfY = G.world.surf[x];
        if (y > surfY + 1) {
          const above = wAt(x, y - 1);
          const woodWall = above === TILE.PLANK || above === TILE.LOG;
          const [r, g, b] = computeLight(x, y, lights, dayL);
          pushInstance(wallMesh, x + 0.5, -y - 0.5, woodWall ? 25 : 24, r * 0.62, g * 0.62, b * 0.66, 1, clamp((y - surfY) / 90, 0, 1));
        }
      }
    }
  }
  // crack overlay
  if (G.mineShown) {
    const st = clamp(G.mineShown.prog * 3, 0, 2.99);
    pushInstance(crackMesh, G.mineShown.x + 0.5, -G.mineShown.y - 0.5, CRACK_CELLS[Math.floor(st)], 1, 1, 1, 0.9, 0);
  }
  for (const m of tileMeshes) { m.userData.mat.uniforms.uMode.value = mode; flushMesh(m); }
  // ambient particles: torch embers + underground fireflies
  if (Math.random() < 0.35) {
    const L = lights[Math.floor(Math.random() * Math.min(lights.length, 12))];
    if (L) spawnP(L.x + (Math.random() - 0.5) * 1.4, L.y - 0.4, (Math.random() - 0.5) * 0.3, -0.8 - Math.random(), 0.7, 1, 0.65, 0.3, -1);
  }
  if (player.y > G.world.surf[clamp(Math.floor(player.x), 0, WORLD_W - 1)] + 12 && Math.random() < 0.12) {
    spawnP(player.x + (Math.random() - 0.5) * 16, player.y + (Math.random() - 0.5) * 10, Math.sin(G.time + player.x) * 0.2, Math.cos(G.time * 1.3) * 0.2, 2.5, 0.55, 0.95, 0.75, 0);
  }
}

// ---------- camera / resize ----------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const aspect = w / h;
  viewH = aspect > 1.55 ? 13.5 : aspect > 1.05 ? 15.5 : 17.5;
  if (document.body.classList.contains('touch')) viewH = aspect > 1.3 ? 11.5 : 16;
  viewW = viewH * aspect;
  camera.left = -viewW / 2; camera.right = viewW / 2; camera.top = viewH / 2; camera.bottom = -viewH / 2;
  camera.updateProjectionMatrix();
  const dpr = Math.min(window.devicePixelRatio || 1, 2) * (settings.quality || 1);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  // particle point scale: pixels per tile
  pMat.uniforms.uScale.value = (h * dpr) / viewH;
}
window.addEventListener('resize', resize);

function updateCamera(dt) {
  let tx, ty;
  if (G.state === 'title' || G.state === 'loading') {
    const scx = G.world ? G.world.spawnX : WORLD_W / 2;
    const scy = G.world ? G.world.surf[G.world.spawnX] : 40;
    tx = scx + Math.sin(G.time * 0.07) * 11;
    ty = scy - 1;
  } else {
    const aim = getAimPoint();
    const lead = 0.14;
    tx = player.x + clamp((aim.x - player.x) * lead, -1.6, 1.6);
    ty = player.y + clamp((aim.y - player.y) * lead * 0.7, -1.1, 1.1);
  }
  const k = 1 - Math.exp(-dt * 5.5);
  G.cam.x = lerp(G.cam.x, tx, k);
  G.cam.y = lerp(G.cam.y, ty, k);
  // clamp soft to world
  G.cam.x = clamp(G.cam.x, viewW / 2 - 6, WORLD_W - viewW / 2 + 6);
  G.cam.y = clamp(G.cam.y, -16, WORLD_H - viewH / 2 + 6);
  // shake
  let sx = 0, sy = 0;
  if (G.shake > 0.001 && settings.shake) {
    sx = (Math.random() - 0.5) * G.shake * 0.7;
    sy = (Math.random() - 0.5) * G.shake * 0.7;
    G.shake *= Math.exp(-dt * 5);
  }
  // pixel-grid snap (whole art pixels)
  const dbH = renderer.domElement.height || 1;
  const ppT = dbH / viewH;
  const snapX = Math.round((G.cam.x + sx) * ppT) / ppT;
  const snapY = Math.round((G.cam.y + sy) * ppT) / ppT;
  camera.position.set(snapX, -snapY, 5);
  camera.updateMatrixWorld();
  // parallax textures
  hillsFar.material.map.offset.x = -(G.cam.x * 0.72) / 54;
  hillsMid.material.map.offset.x = -(G.cam.x * 0.45) / 76;
  skyMesh.position.set(G.cam.x, -G.cam.y - 2.25, -30);
  // clouds: wrap around camera with wind drift
  for (const c of clouds) {
    const u = c.userData;
    let cx = u.bx + G.time * u.sp * 1.2 - G.cam.x * 0.35;
    const span = viewW + 70;
    cx = ((cx - (G.cam.x - span / 2)) % span + span) % span + G.cam.x - span / 2;
    c.position.set(cx, -50.5 + u.y, -20);
  }
}

// ---------- music state ----------
let musicMode = 'day';
function musicSwitch(mode) {
  if (mode === 'boss') { audio.playTrack('night', 1); musicMode = 'boss'; return; }
  musicMode = isNightHour() ? 'night' : 'day';
  audio.playTrack(musicMode);
}
setInterval(() => {
  if (G.state === 'playing' && musicMode !== 'boss') musicSwitch('time');
}, 5000);

// ---------- HUD refresh ----------
let craftBenchCache = null;
function refreshHud() {
  const invWas = G.invDirty;
  if (G.invDirty) { buildHotbar(); buildResChips(); G.invDirty = false; }
  const cm = $('craft-modal');
  if (cm && !cm.classList.contains('hidden')) {
    const benchNow = nearBench();
    if (invWas || benchNow !== craftBenchCache) { craftBenchCache = benchNow; renderCraft(); }
  }
}

// ---------- pause / menus wiring ----------
function fadePulse() {
  const f = $('fade');
  f.style.transition = 'none'; f.style.opacity = 1;
  requestAnimationFrame(() => { f.style.transition = 'opacity .5s ease'; f.style.opacity = 0; });
}
function togglePause(on) {
  if (G.state !== 'playing') return;
  G.paused = on;
  $('pause-modal').classList.toggle('hidden', !on);
  if (on) { audio.click(); saveGame(); $('btn-resume').focus(); }
  else audio.back();
}
$('btn-resume').addEventListener('click', () => togglePause(false));
$('btn-pause-hud').addEventListener('click', () => togglePause(true));
$('btn-settings-pause').addEventListener('click', () => { openSettings(); });
$('btn-save-title').addEventListener('click', () => {
  saveGame();
  G.paused = false; $('pause-modal').classList.add('hidden');
  toTitle();
});
$('btn-reset-world').addEventListener('click', e => {
  const b = e.currentTarget;
  if (b.dataset.confirm !== '1') {
    b.dataset.confirm = '1'; b.textContent = 'Really erase this world?';
    setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'Abandon World…'; }, 3000);
    audio.denied(); return;
  }
  try { localStorage.removeItem(SAVE_KEY); } catch (err) {}
  location.reload();
});
function toTitle() {
  G.state = 'title';
  document.body.classList.remove('playing');
  $('hud').classList.add('hidden');
  $('dialogue').classList.add('hidden'); G.dlgQueue = null;
  clearEnemies(); clearProjectiles();
  $('boss-wrap').classList.add('hidden');
  refreshTitleButtons();
  $('title-screen').classList.remove('hidden');
  audio.playTrack('day');
  fadePulse();
}
function clearProjectiles() { for (const p of G.projectiles) p.spr.visible = false; G.projectiles = []; }
function refreshTitleButtons() {
  const has = hasSave();
  $('btn-continue').classList.toggle('hidden', !has);
  const sv = has ? loadSaveData() : null;
  $('save-info').textContent = has && sv ? `Save found — Day ${sv.day || 1} · ${Object.values(sv.stats || {}).length ? 'the vein remembers you' : ''}` : '';
}
let settingsFromPause = false;
function openSettings() {
  settingsFromPause = G.paused;
  $('settings-modal').classList.remove('hidden');
  syncSettingsUI();
  audio.click();
}
function syncSettingsUI() {
  $('set-master').value = settings.master; $('set-music').value = settings.music; $('set-sfx').value = settings.sfx;
  $('set-quality').value = String(settings.quality || 1);
  const sh = $('set-shake'); sh.classList.toggle('on', !!settings.shake); sh.setAttribute('aria-checked', String(!!settings.shake));
}
$('btn-settings-title').addEventListener('click', () => { settingsFromPause = false; openSettings(); });
$('btn-settings-close').addEventListener('click', () => { $('settings-modal').classList.add('hidden'); audio.back(); if (settingsFromPause && G.paused) $('btn-resume').focus(); });
$('set-master').addEventListener('input', e => { settings.master = +e.target.value; audio.applySettings(); saveSettings(); });
$('set-music').addEventListener('input', e => { settings.music = +e.target.value; audio.applySettings(); saveSettings(); });
$('set-sfx').addEventListener('input', e => { settings.sfx = +e.target.value; audio.applySettings(); saveSettings(); audio.click(); });
$('set-quality').addEventListener('change', e => { settings.quality = parseFloat(e.target.value); saveSettings(); resize(); audio.click(); });
function toggleShake() { settings.shake = !settings.shake; saveSettings(); syncSettingsUI(); audio.click(); }
$('set-shake').addEventListener('click', toggleShake);
$('set-shake').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleShake(); } });
function wireHoverSfx(scope) {
  scope.querySelectorAll('.btn, .icon-btn, .slot').forEach(el => {
    if (el.dataset.sfx) return; el.dataset.sfx = 1;
    el.addEventListener('mouseenter', () => audio.hover());
    el.addEventListener('click', () => audio.click());
  });
}

// menu keyboard navigation
function menuNav(dir, e) {
  e.preventDefault();
  const containers = [];
  if (G.state === 'title' && !$('title-screen').classList.contains('hidden')) containers.push($('title-screen'));
  if (G.paused) containers.push($('pause-modal'));
  if (G.state === 'dead') containers.push($('death-screen'));
  if (G.state === 'victory') containers.push($('victory-screen'));
  for (const c of containers) {
    const btns = [...c.querySelectorAll('button')].filter(b => !b.classList.contains('hidden') && !b.disabled);
    if (!btns.length) continue;
    const cur = btns.indexOf(document.activeElement);
    const next = btns[(cur + dir + btns.length) % btns.length];
    next.focus(); audio.hover();
    return;
  }
}

// ---------- world init / new game ----------
function resetRunState(seed) {
  G.world = genWorld(seed);
  G.diffs = {}; G.torches = new Set();
  G.inv = defaultInv(); G.tools = defaultTools(); G.ownedTools = new Set(['pickRusted', 'swordRusted', 'axeRusted']);
  G.sel = 1;
  G.clockSec = 8 * 3600; G.day = 1;
  G.stats = { mined: 0, crafted: 0, kills: 0, deaths: 0, playSec: 0 };
  G.objectiveIdx = 0; G.flags = {}; G.bossDown = false;
  player.hp = player.maxHp;
  player.x = G.world.spawnX + 0.5;
  player.y = G.world.surf[G.world.spawnX] - 2;
  player.vx = player.vy = 0; player.face = 1;
  wren.x = G.world.spawnX + 3; wren.y = G.world.surf[G.world.spawnX + 3] - 1;
  // starter torches at spawn (lantern-light tutorial)
  addTorch(G.world.spawnX - 2, G.world.surf[G.world.spawnX - 2] - 1);
  addTorch(G.world.spawnX + 5, G.world.surf[G.world.spawnX + 5] - 1);
  G.cam.x = player.x; G.cam.y = player.y;
  clearEnemies(); clearProjectiles(); clearDrops();
  G.invDirty = true;
  setToolSprite('pickRusted');
  selectSlot(1, true);
  buildHearts();
  $('dlg-name').textContent = 'WREN · LANTERN-KEEPER';
}
function clearDrops() { for (const d of G.drops) scene.remove(d.grp); G.drops = []; }
function applySave(sv) {
  G.world = genWorld(sv.seed);
  G.diffs = sv.diffs || {};
  for (const k in G.diffs) {
    const [x, y] = k.split(',').map(Number);
    if (x >= 0 && y >= 0 && x < WORLD_W && y < WORLD_H) G.world.tiles[y * WORLD_W + x] = G.diffs[k];
  }
  G.torches = new Set(sv.torches || []);
  G.inv = sv.inv || defaultInv();
  for (const r of BAG_RES) if (!(r in G.inv.res)) G.inv.res[r] = 0;
  if (!G.inv.items) G.inv.items = { torchItm: 0, benchItm: 0 };
  G.tools = sv.tools || defaultTools();
  G.ownedTools = new Set(sv.ownedTools || ['pickRusted', 'swordRusted', 'axeRusted']);
  G.sel = sv.sel || 1;
  G.clockSec = sv.clockSec ?? 8 * 3600; G.day = sv.day || 1;
  G.stats = Object.assign({ mined: 0, crafted: 0, kills: 0, deaths: 0, playSec: 0 }, sv.stats || {});
  G.objectiveIdx = sv.objectiveIdx || 0;
  G.flags = sv.flags || {}; G.bossDown = !!sv.bossDown;
  player.hp = clamp(sv.hp ?? 100, 1, 100);
  player.x = sv.px ?? (G.world.spawnX + 0.5);
  player.y = sv.py ?? (G.world.surf[G.world.spawnX] - 2);
  player.vx = player.vy = 0;
  // Wren near spawn (find ground near player spawn)
  wren.x = G.world.spawnX + 3; wren.y = G.world.surf[G.world.spawnX + 3] - 1;
  G.cam.x = player.x; G.cam.y = player.y;
  clearEnemies(); clearProjectiles(); clearDrops();
  G.invDirty = true;
  setToolSprite(G.tools.pick);
  selectSlot(G.sel, true);
  buildHearts();
}
function startPlaying(fresh) {
  G.state = 'playing'; G.paused = false;
  $('title-screen').classList.add('hidden');
  $('loading-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  document.body.classList.add('playing');
  $('pause-modal').classList.add('hidden');
  musicSwitch('time');
  fadePulse();
  buildHotbar(); buildResChips(); buildHearts();
  updateObjectives();
  if (fresh) {
    setTimeout(() => showDialogue(INTRO_LINES, true), 900);
  }
  saveGame();
}
$('btn-continue').addEventListener('click', () => {
  audio.unlock(); audio.click();
  const sv = loadSaveData();
  if (!sv) return;
  fadePulse();
  applySave(sv);
  startPlaying(false);
  toast(`Day ${G.day} — welcome back, Vein-Digger`);
});
$('btn-new').addEventListener('click', e => {
  audio.unlock();
  const b = e.currentTarget;
  if (hasSave() && b.dataset.confirm !== '1') {
    b.dataset.confirm = '1'; b.textContent = '⚠ Erase old world? Click again';
    audio.denied();
    setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'New World'; }, 3200);
    return;
  }
  b.dataset.confirm = ''; b.textContent = 'New World';
  audio.click();
  fadePulse();
  runLoadingSequence(() => {
    const seed = (Math.random() * 0xffffffff) >>> 0;
    resetRunState(seed);
    startPlaying(true);
  });
});
$('btn-how').addEventListener('click', () => { $('howto-modal').classList.remove('hidden'); audio.click(); });
$('btn-how-close').addEventListener('click', () => { $('howto-modal').classList.add('hidden'); audio.back(); });

// ---------- main loop ----------
let lastT = performance.now(), accum = 0;
const FIXED = 1 / 60;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  G.time += dt;
  pollGamepad();
  const simulating = G.state === 'playing' && !G.paused;
  if (simulating) {
    accum += dt;
    let steps = 0;
    while (accum >= FIXED && steps < 5) {
      accum -= FIXED; steps++;
      G.clockSec += FIXED; G.stats.playSec += FIXED;
      if (Math.floor(G.clockSec / 86400) + 1 !== G.day) { /* day rollover handled loosely */ }
      const expectedDay = 1 + Math.floor((G.clockSec - 8 * 3600) / 86400);
      if (expectedDay > G.day) { G.day = expectedDay; toast(`— Day ${G.day} —`); audio.heal(); }
      updatePlayer(FIXED);
      updateEnemies(FIXED);
      updateBoss(FIXED);
      updateProjectiles(FIXED);
      updateDrops(FIXED);
      spawnDirector(FIXED);
      G.objTimer -= FIXED;
      if (G.objTimer <= 0) { G.objTimer = 0.3; updateObjectives(); }
      G.saveTimer -= FIXED;
      if (G.saveTimer <= 0) { G.saveTimer = 8; saveGame(); }
    }
    if (G.dlgQueue) updateDialogue(dt);
  } else if (G.state === 'title' || G.state === 'loading') {
    // ambient idle: player breathing at spawn, grounded (no physics in attract mode)
    playerBody.userData.setFrame(0);
    if (G.world) {
      const px2 = clamp(Math.floor(player.x), 0, WORLD_W - 1);
      player.y = G.world.surf[px2] - player.h / 2 - 0.01;
      wren.y = G.world.surf[clamp(Math.floor(wren.x), 0, WORLD_W - 1)] - 0.68;
    }
  }
  if (G.dlgQueue && !simulating) updateDialogue(dt);

  // entity world → three positions (y flip)
  playerGroup.position.set(player.x, -player.y, 0.35);
  playerGroup.rotation.z = player.inWater ? Math.sin(G.time * 3) * 0.06 : 0;
  wrenGroup.position.set(wren.x, -wren.y, 0.3);
  wrenBody.scale.y = 1 + Math.sin(G.time * 1.8) * 0.015;
  wrenGlow.material.opacity = 0.42 + Math.sin(G.time * 7) * 0.08;

  // leaves ambient on surface
  if (G.world && simulating && Math.random() < 0.06) {
    const sx = clamp(Math.floor(player.x), 1, WORLD_W - 2);
    const sy = G.world.surf[sx];
    if (player.y < sy + 4) spawnP(player.x + (Math.random() - 0.5) * 18, player.y - 4 - Math.random() * 3, 0.6 + Math.sin(G.time) * 0.4, 0.7, 2.2, 0.35, 0.72, 0.37, 0.4);
  }
  updateParticles(simulating || G.state === 'title' ? dt : dt * 0.2);
  updateCamera(dt);
  const dayL = updateSky();
  if (G.world) renderTiles(dayL);
  // entity tint by depth of day (cheap: group children materials) — sprite materials share clone per entity, tint via color
  const depthBelow = G.world ? player.y - G.world.surf[clamp(Math.floor(player.x), 0, WORLD_W - 1)] : 0;
  const shade = clamp(0.25 + dayL.daylight * 0.85 - clamp(depthBelow / 60, 0, 0.55), 0.18, 1);
  // (tile shader does the real lighting; sprites get a soft global shade)
  playerBody.material.color.setRGB(shade, shade, shade);
  for (const e of G.enemies) { const b = e.grp.userData.body; if (b && e.hurtT <= 0) b.material.color.setRGB(shade, shade, shade); }
  refreshHud();
  renderer.render(scene, camera);
}

// ---------- boot / loading ----------
const LOAD_TIPS = [
  'Tip: Darkness is just unclaimed treasure.',
  'Tip: Gel from slimes + wood = torchlight.',
  'Tip: Build your arena BEFORE you summon anything.',
  'Tip: Ember Crystal glows cyan deep below.',
  'Tip: Wren talks. E is cheap. Listen.',
];
async function runLoadingSequence(after) {
  const ls = $('loading-screen');
  ls.classList.remove('hidden');
  $('title-screen').classList.add('hidden');
  $('press-start').classList.add('hidden');
  $('load-track').classList.remove('hidden');
  const total = 6; let done = 0;
  const step = async (label) => {
    $('load-tip').textContent = label;
    done++;
    $('load-bar-fill').style.width = Math.round(done / total * 100) + '%';
    await new Promise(r => setTimeout(r, 210));
  };
  await step('Carving a world from seed…');
  await step('Raising hills, planting trees…');
  await step(LOAD_TIPS[Math.floor(Math.random() * LOAD_TIPS.length)]);
  await step('Hiding ember crystal in the deep…');
  await step('Waking Wren the Lantern-Keeper…');
  await step('Polishing lanterns…');
  after();
}
async function boot() {
  resize();
  fadePulse(); // reveal the loading screen immediately — never strand the player on black
  wireHoverSfx(document);
  buildHearts();
  // peek world for title attract background (regenerated properly on New/Continue)
  const sv = loadSaveData();
  if (sv) applySave(sv);
  else resetRunState((Math.random() * 0xffffffff) >>> 0);
  G.state = 'loading';
  // loading sequence then PRESS START
  const ls = $('loading-screen');
  let done = 0; const total = 6;
  const step = async (label) => {
    $('load-tip').textContent = label;
    done++; $('load-bar-fill').style.width = Math.round(done / total * 100) + '%';
    await new Promise(r => setTimeout(r, 240));
  };
  await step('Carving a world from seed…');
  await step('Raising hills, planting trees…');
  await step(LOAD_TIPS[0]);
  await step(LOAD_TIPS[3]);
  await step('Waking Wren the Lantern-Keeper…');
  await step('Polishing lanterns…');
  $('load-track').classList.add('hidden');
  $('load-tip').textContent = '';
  $('press-start').classList.remove('hidden');
  $('press-start').focus();
  const urlp = new URLSearchParams(location.search);
  const viewParam = urlp.get('view');
  if (viewParam) G.viewMode = { final: 0, albedo: 1, light: 2, depth: 3 }[viewParam] ?? 0;
  if (urlp.get('autostart') === '1') {
    $('press-start').click();
  }
}
$('press-start').addEventListener('click', () => {
  audio.unlock(); audio.click();
  $('loading-screen').classList.add('hidden');
  G.state = 'title';
  refreshTitleButtons();
  $('title-screen').classList.remove('hidden');
  $('btn-continue') && !$('btn-continue').classList.contains('hidden') ? $('btn-continue').focus() : $('btn-new').focus();
  audio.playTrack('day');
  fadePulse();
  wireHoverSfx(document);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { saveGame(); if (G.state === 'playing' && !G.paused) togglePause(true); } });
window.addEventListener('beforeunload', saveGame);

requestAnimationFrame(frame);
boot();

// ---------- QA / debug hooks (also serves Pixelcore capture contract) ----------
window.__terra = {
  get state() { return G.state; },
  get player() { return { x: player.x, y: player.y, hp: player.hp, face: player.face }; },
  get objective() { return G.objectiveIdx; },
  give(res, n) { if (G.inv.res[res] !== undefined) G.inv.res[res] += n; else if (G.inv.items[res] !== undefined) G.inv.items[res] += n; G.invDirty = true; },
  setHour(h) { setHour(h); },
  teleport(x, y) { player.x = x; player.y = y; player.vx = player.vy = 0; G.cam.x = x; G.cam.y = y; },
  tileAt(x, y) { return wAt(x, y); },
  setTile(x, y, t) { setTile(x, y, t); },
  summonBoss() { summonBoss(); },
  bossHp() { return G.boss ? Math.round(G.boss.hp) : null; },
  bossPos() { return G.boss ? { x: Math.round(G.boss.x * 10) / 10, y: Math.round(G.boss.y * 10) / 10, state: G.boss.state } : null; },
  worldToScreen(x, y) { return worldToScreen(x, y); },
  placeTorchAt(x, y) {
    if ((G.inv.items.torchItm || 0) <= 0) return false;
    if (wAt(x, y) !== TILE.AIR) return false;
    if (!(isSolidAt(x - 1, y) || isSolidAt(x + 1, y) || isSolidAt(x, y + 1) || isSolidAt(x, y - 1))) return false;
    addTorch(x, y); G.inv.items.torchItm--; G.invDirty = true; return true;
  },
  torchCount() { return G.inv.items.torchItm || 0; },
  invRes() { return { ...G.inv.res }; },
  mineDebug() {
    const aim = getAimPoint();
    return {
      use: input.useHeld, place: input.placeHeld, sel: G.sel,
      slot: slotDefs()[G.sel - 1], aim: { x: Math.round(aim.x * 10) / 10, y: Math.round(aim.y * 10) / 10 },
      aimTile: { x: Math.floor(aim.x), y: Math.floor(aim.y), t: wAt(Math.floor(aim.x), Math.floor(aim.y)) },
      prog: Math.round((G.mineProg || 0) * 100) / 100, target: G.mineTarget, shown: G.mineShown,
      swingCd: Math.round((G.swingCd || 0) * 100) / 100, player: { x: Math.round(player.x * 10) / 10, y: Math.round(player.y * 10) / 10 },
    };
  },
  startNew(seed) { resetRunState(seed ?? 4242); startPlaying(true); },
  startContinue() { const sv = loadSaveData(); if (sv) { applySave(sv); startPlaying(false); } },
  pressStart() { $('press-start').click(); },
  stats() { return { ...G.stats, day: G.day, hour: (G.clockSec / 3600) % 24 }; },
};
window.__px = {
  ready: true,
  capture: async (view) => {
    const map = { final: 0, albedo: 1, light: 2, depth: 3, occluder: 3, normal: 1 };
    const mode = map[view] ?? 0;
    for (const m of tileMeshes) m.userData.mat.uniforms.uMode.value = mode;
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png'); // harness contract: data:URL PNG
    for (const m of tileMeshes) m.userData.mat.uniforms.uMode.value = G.viewMode;
    return url;
  },
  time: (t) => { /* this renderer animates from rAF clock; seek is best-effort */ },
  step: (n) => { /* fixed-step sim advances via rAF; harness stepping is best-effort */ },
};
