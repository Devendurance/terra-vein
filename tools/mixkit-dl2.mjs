import { chromium } from 'playwright-core';
const browser = await chromium.launch({
  executablePath: '/home/endy/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--mute-audio'],
});
const ctx = await browser.newContext({ acceptDownloads: true });
const page = await ctx.newPage();
await page.goto('https://mixkit.co/free-sound-effects/game/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(4000);

// Dump structure: every button with aria-label/title + nearest preceding title text
const dump = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button, a')];
  return btns.map((b, i) => ({
    i,
    label: (b.getAttribute('aria-label') || b.title || b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50),
    href: (b.getAttribute('href') || '').slice(0, 80),
  })).filter(x => /download/i.test(x.label) || /download/i.test(x.href)).slice(0, 12);
});
console.log('download buttons sample:', JSON.stringify(dump, null, 1));

async function grab(titleText, out) {
  await page.evaluate(() => document.querySelectorAll('[data-tv-grab]').forEach(e => e.removeAttribute('data-tv-grab')));
  const clicked = await page.evaluate((t) => {
    const els = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && (e.textContent || '').trim() === t);
    if (!els.length) return 'title-not-found';
    let el = els[0];
    for (let lvl = 0; lvl < 9 && el; lvl++) {
      el = el.parentElement;
      if (!el) break;
      const btn = [...el.querySelectorAll('button, a')].find(b => /download/i.test(b.getAttribute('aria-label') || '') || /download/i.test(b.getAttribute('href') || '') || (b.textContent || '').trim().toLowerCase() === 'download');
      if (btn) { btn.scrollIntoView({ block: 'center' }); btn.setAttribute('data-tv-grab', '1'); return 'found-at-level-' + lvl + ':' + (btn.getAttribute('aria-label') || btn.getAttribute('href') || btn.textContent || '').trim().slice(0, 60); }
    }
    return 'no-button';
  }, titleText);
  console.log(titleText, '->', clicked);
  if (!String(clicked).startsWith('found')) return false;
  await page.waitForTimeout(600);
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
    page.locator('[data-tv-grab="1"]').first().click().catch(e => console.log(' click err', String(e).slice(0, 140))),
  ]);
  if (dl) {
    console.log(' got download:', dl.suggestedFilename());
    await dl.saveAs(out);
    return true;
  }
  console.log(' no download event for', titleText);
  return false;
}
await grab('Game bonus reached', '/tmp/opencode/mixkit-pickup.wav');
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
await grab('Game experience level increased', '/tmp/opencode/mixkit-craft.wav');
await browser.close();
console.log('done');
