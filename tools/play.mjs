// Scripted headless play-test of the game (index.html).
// usage: node tools/play.mjs '<json steps>' [query] [outDir]
//   step: { eval: "js using g = window.__game" } | { shot: "name" } | { advance: seconds } | { wait: ms }
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const steps = JSON.parse(process.argv[2] || '[]');
const query = process.argv[3] || '';
const out = process.argv[4] || '/tmp/game';
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
const t0 = Date.now();
await page.goto(`http://localhost:5173/index.html?manual&capture&${query}`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 90000 }).catch(() => logs.push('timeout waiting for __ready'));
console.log('load', ((Date.now() - t0) / 1000).toFixed(1) + 's');
for (const s of steps) {
  try {
    if (s.eval) {
      const r = await page.evaluate(`(() => { const g = window.__game; return (${s.eval}); })()`);
      if (r !== undefined) console.log(s.label || 'eval', JSON.stringify(r));
    }
    if (s.advance) await page.evaluate((sec) => window.__game.advance(sec), s.advance);
    if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
    if (s.shot) { await page.screenshot({ path: `${out}/${s.shot}.png` }); console.log('shot', s.shot); }
  } catch (e) { logs.push('step error: ' + e.message); }
}
if (logs.length) console.log('LOGS\n' + [...new Set(logs)].slice(0, 20).join('\n'));
await browser.close();
