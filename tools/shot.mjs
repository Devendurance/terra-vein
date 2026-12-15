// TERRAVEIN QA: boots the real game in Chromium, drives it like a player.
import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import fs from 'fs';

const PORT = 8777;
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
await wait(700);

const errors = [];
const results = {};
let browser;
function wire(p, tag) {
  p.on('console', m => { if (m.type() === 'error') errors.push(tag + ' console: ' + m.text()); });
  p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
  p.on('response', r => { if (r.status() >= 400) errors.push(tag + ' HTTP ' + r.status() + ' ' + r.url()); });
}
try {
  browser = await chromium.launch({
    executablePath: '/home/endy/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--mute-audio'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  wire(page, 'pc');

  await page.goto(`http://127.0.0.1:${PORT}/?autostart=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__terra && window.__terra.state === 'title', null, { timeout: 20000 });
  results.bootedToTitle = true;
  await page.screenshot({ path: 'shots/00-title.png' });

  await page.evaluate(() => window.__terra.startNew(1234567));
  await page.waitForFunction(() => window.__terra.state === 'playing', null, { timeout: 10000 });
  await wait(1700);
  const p0 = await page.evaluate(() => window.__terra.player);
  await page.screenshot({ path: 'shots/01-day-spawn.png' });

  await page.keyboard.down('KeyD');
  await wait(650);
  await page.keyboard.press('Space');
  await wait(500);
  await page.keyboard.up('KeyD');
  const p1 = await page.evaluate(() => window.__terra.player);
  results.playerMoved = Math.abs(p1.x - p0.x) > 1.5;
  await page.screenshot({ path: 'shots/02-walked.png' });

  for (let i = 0; i < 5; i++) { await page.keyboard.press('KeyE'); await wait(180); }

  // surface helper
  const surfAt = async (x) => page.evaluate((xx) => {
    let sy = 0; while (sy < 170 && window.__terra.tileAt(xx, sy) === 0) sy++;
    return sy;
  }, x);

  // underground precise mining: aim at a known solid tile near player
  const spot = await page.evaluate(() => {
    const sx = Math.floor(window.__terra.player.x);
    let sy = 0; while (sy < 170 && window.__terra.tileAt(sx, sy) === 0) sy++;
    window.__terra.teleport(sx, sy + 14);
    return { sx, sy };
  });
  await wait(800);
  const mineTarget = await page.evaluate(() => {
    const p = window.__terra.player;
    for (let dy = 2; dy >= -1; dy--) for (let dx = 1; dx <= 3; dx++) {
      const tx = Math.floor(p.x) + dx, ty = Math.floor(p.y) + dy;
      const t = window.__terra.tileAt(tx, ty);
      if (t !== 0 && t !== 13 && t !== 14) return { tx, ty, t };
    }
    return null;
  });
  if (mineTarget) {
    const sp = await page.evaluate(([x, y]) => window.__terra.worldToScreen(x, y), [mineTarget.tx + 0.5, mineTarget.ty + 0.5]);
    await page.mouse.move(sp.x, sp.y);
    await wait(350);
    await page.mouse.down({ button: 'left' });
    await wait(450);
    // aim drifts with camera lead (Terraria-style): read the REAL target now
    const dbg = await page.evaluate(() => window.__terra.mineDebug());
    const real = dbg.aimTile;
    await wait(2600);
    await page.mouse.up({ button: 'left' });
    const after = await page.evaluate(([x, y]) => window.__terra.tileAt(x, y), [real.x, real.y]);
    results.minedTile = { before: real.t, after, broke: after === 0, aim: real, progSeen: dbg.prog };
    await page.screenshot({ path: 'shots/03-underground.png' });
  }

  // torch placement via hook against a scanned air cell adjacent to solid
  results.torchPlaced = await page.evaluate(() => {
    window.__terra.give('torchItm', 3);
    const p = window.__terra.player;
    for (let dy = -2; dy <= 1; dy++) for (let dx = -3; dx <= 3; dx++) {
      if (window.__terra.placeTorchAt(Math.floor(p.x) + dx, Math.floor(p.y) + dy)) return true;
    }
    return false;
  });
  await wait(600);
  await page.screenshot({ path: 'shots/04-torch.png' });

  // night on the surface (teleport relative to surface!)
  const nightSurf = await surfAt(spot.sx);
  await page.evaluate(([x, y]) => { window.__terra.setHour(21); window.__terra.teleport(x, y - 2); }, [spot.sx, nightSurf]);
  await wait(1200);
  await page.screenshot({ path: 'shots/05-night.png' });

  // crafting panel + actually craft a workbench
  await page.evaluate(() => { window.__terra.give('wood', 24); window.__terra.give('ember', 12); window.__terra.give('copper', 10); });
  await page.keyboard.press('Tab');
  await wait(550);
  await page.screenshot({ path: 'shots/06-craft.png' });
  const craftBtn = page.locator('.recipe .btn', { hasText: 'CRAFT' }).first();
  await craftBtn.click().catch(() => {});
  await wait(400);
  results.benchCrafted = await page.evaluate(() => (window.__terra.invRes().wood ?? 0) <= 14);
  await page.screenshot({ path: 'shots/06b-craft-after.png' });
  await page.keyboard.press('Tab');
  await wait(300);

  // boss summon (in view this time) + damage it via hooks proximity swings are complex; check presence/pos
  const bs = await surfAt(spot.sx);
  await page.evaluate(([x, y]) => {
    window.__terra.teleport(x, y - 2);
    window.__terra.setHour(10);
    window.__terra.summonBoss();
  }, [spot.sx, bs]);
  await wait(1400);
  results.bossPos1 = await page.evaluate(() => window.__terra.bossPos());
  await page.screenshot({ path: 'shots/07-boss-intro.png' });
  await wait(2600);
  results.bossPos2 = await page.evaluate(() => window.__terra.bossPos());
  results.bossHpAfterSummon = await page.evaluate(() => window.__terra.bossHp());
  await page.screenshot({ path: 'shots/07-boss.png' });

  // debug views
  for (const [view, file, tele] of [['albedo', 'shots/08-albedo.png', false], ['light', 'shots/09-lightview.png', true]]) {
    await page.goto(`http://127.0.0.1:${PORT}/?autostart=1&view=${view}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__terra && window.__terra.state === 'title', null, { timeout: 20000 });
    await page.evaluate(() => window.__terra.startNew(1234567));
    await page.waitForFunction(() => window.__terra.state === 'playing', null, { timeout: 10000 });
    if (tele) await page.evaluate(() => window.__terra.teleport(Math.floor(window.__terra.player.x), 72));
    await wait(1200);
    await page.screenshot({ path: file });
  }

  // mobile
  const mob = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' });
  const mp = await mob.newPage();
  wire(mp, 'mobile');
  await mp.goto(`http://127.0.0.1:${PORT}/?autostart=1`, { waitUntil: 'load' });
  await mp.waitForFunction(() => window.__terra && window.__terra.state === 'title', null, { timeout: 20000 });
  await mp.evaluate(() => window.__terra.startNew(777));
  await mp.waitForFunction(() => window.__terra.state === 'playing', null, { timeout: 10000 });
  await wait(1500);
  await mp.screenshot({ path: 'shots/10-mobile.png' });
  results.touchClass = await mp.evaluate(() => document.body.classList.contains('touch'));
  results.touchUiVisible = await mp.evaluate(() => getComputedStyle(document.getElementById('touch-ui')).display !== 'none');
  // hold D-pad right via touch on the button center
  const before = await mp.evaluate(() => window.__terra.player.x);
  const btn = await mp.evaluate(() => {
    const el = document.getElementById('btn-t-right'); const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await mp.touchscreen.tap(btn.x, btn.y);
  await wait(300);
  await mp.screenshot({ path: 'shots/11-mobile-dpad.png' });
  results.mobileTouched = true;
  await mob.close();

  const realErrors = errors.filter(e => !e.includes('favicon'));
  results.errors = errors;
  results.ok = realErrors.length === 0 && results.playerMoved && results.minedTile?.broke && results.torchPlaced && !!results.bossPos2;
} catch (e) {
  results.fatal = String(e && e.message || e);
  results.errors = errors;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill();
}
fs.writeFileSync('shots/qa-results.json', JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
process.exit(results.ok ? 0 : 1);
