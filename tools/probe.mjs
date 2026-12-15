import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
const PORT = 8778;
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
await wait(700);
const browser = await chromium.launch({
  executablePath: '/home/endy/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto(`http://127.0.0.1:${PORT}/?autostart=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__terra && window.__terra.state === 'title', null, { timeout: 20000 });
await page.evaluate(() => window.__terra.startNew(1234567));
await page.waitForFunction(() => window.__terra.state === 'playing', null, { timeout: 10000 });
await wait(1500);
for (let i = 0; i < 6; i++) { await page.keyboard.press('KeyE'); await wait(150); }
// target: solid tile below-right of player feet
const tgt = await page.evaluate(() => {
  const p = window.__terra.player;
  const tx = Math.floor(p.x) + 1, ty = Math.floor(p.y) + 2;
  return { tx, ty, t: window.__terra.tileAt(tx, ty), sp: window.__terra.worldToScreen(tx + 0.5, ty + 0.5) };
});
console.log('target', tgt);
await page.mouse.move(tgt.sp.x, tgt.sp.y);
await wait(300);
console.log('before down', JSON.stringify(await page.evaluate(() => window.__terra.mineDebug())));
await page.mouse.down({ button: 'left' });
for (let i = 0; i < 6; i++) {
  await wait(350);
  console.log('hold', i, JSON.stringify(await page.evaluate(() => window.__terra.mineDebug())));
}
await page.screenshot({ path: 'shots/probe-mine.png' });
await page.mouse.up({ button: 'left' });
console.log('tile after', await page.evaluate(([x, y]) => window.__terra.tileAt(x, y), [tgt.tx, tgt.ty]));
await browser.close();
server.kill();
