// Human-flow probe: NO autostart. Load like a person, wait, look, click PRESS START, enter world.
import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
const PORT = 8781;
const LIVE = process.argv[2] || null; // pass live URL to probe production
const server = LIVE ? null : spawn('python3', ['-m', 'http.server', String(PORT)], { stdio: 'ignore' });
const url = LIVE || `http://127.0.0.1:${PORT}/`;
const wait = ms => new Promise(r => setTimeout(r, ms));
await wait(600);
const browser = await chromium.launch({
  executablePath: '/home/endy/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(url, { waitUntil: 'load' });
await wait(2600); // longer than the ~1.5s loading sequence: PRESS START should be VISIBLE
const state1 = await page.evaluate(() => {
  const fade = document.getElementById('fade');
  const ps = document.getElementById('press-start');
  return {
    fadeOpacity: fade ? getComputedStyle(fade).opacity : 'none',
    pressStartVisible: ps ? (ps.offsetParent !== null && !ps.classList.contains('hidden')) : false,
    tip: document.getElementById('load-tip')?.textContent || '',
  };
});
await page.screenshot({ path: 'shots/probe-human-1-loadscreen.png' });
 console.log('AFTER LOAD:', JSON.stringify(state1));
await page.click('#press-start');
await wait(900);
const state2 = await page.evaluate(() => ({
  titleVisible: !document.getElementById('title-screen').classList.contains('hidden'),
}));
console.log('AFTER PRESS START:', JSON.stringify(state2));
await page.screenshot({ path: 'shots/probe-human-2-title.png' });
await page.click('#btn-new');
await wait(2600);
const state3 = await page.evaluate(() => window.__terra?.state);
console.log('AFTER NEW WORLD:', state3, 'errors:', JSON.stringify(errs));
await page.screenshot({ path: 'shots/probe-human-3-playing.png' });
await browser.close();
if (server) server.kill();
const ok = state1.fadeOpacity === '0' && state1.pressStartVisible && state2.titleVisible && state3 === 'playing' && errs.length === 0;
console.log(ok ? 'HUMAN FLOW OK' : 'HUMAN FLOW BROKEN');
process.exit(ok ? 0 : 1);
