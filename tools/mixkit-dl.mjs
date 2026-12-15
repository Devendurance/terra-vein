// Try Mixkit's own download button for two game SFX (227 bonus, 257 level-up).
import { chromium } from 'playwright-core';
const browser = await chromium.launch({
  executablePath: '/home/endy/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--mute-audio'],
});
const ctx = await browser.newContext({ acceptDownloads: true });
const page = await ctx.newPage();
page.on('response', async r => {
  const u = r.url();
  if (u.includes('download') || u.includes('.mp3') || u.includes('.wav')) {
    console.log('RESP', r.status(), u.slice(0, 160));
  }
});
await page.goto('https://mixkit.co/free-sound-effects/game/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(4000);
const title = await page.title();
console.log('page title:', title);
const info = await page.evaluate(() => {
  const els = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && /Game bonus reached|Game experience level increased/.test(e.textContent || ''));
  return els.map(e => {
    let p = e; for (let i = 0; i < 6 && p; i++) p = p.parentElement;
    return { text: e.textContent.trim().slice(0, 60), cardText: (p?.textContent || '').slice(0, 120).replace(/\s+/g, ' '), btns: p ? [...p.querySelectorAll('button, a')].map(b => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40)).slice(0, 6) : [] };
  });
});
console.log(JSON.stringify(info, null, 1));
// try clicking a download-looking button inside the bonus card
try {
  const card = page.locator(':text("Game bonus reached")').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await page.waitForTimeout(2500);
  const dlBtn = page.locator('button:has-text("Download"), a:has-text("Download")').first();
  console.log('dlBtn count', await page.locator('button:has-text("Download"), a:has-text("Download")').count());
  if (await dlBtn.count()) {
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 12000 }).catch(() => null),
      dlBtn.click().catch(e => console.log('click err', String(e).slice(0, 120))),
    ]);
    if (dl) {
      console.log('DOWNLOAD filename:', dl.suggestedFilename());
      await dl.saveAs('/tmp/opencode/mixkit-bonus-download.bin');
      console.log('saved');
    } else console.log('no download event');
  }
} catch (e) { console.log('flow err', String(e).slice(0, 300)); }
await page.screenshot({ path: 'shots/mixkit-page.png' }).catch(() => {});
await browser.close();
console.log('done');
