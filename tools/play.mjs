// Scripted headless play-test of the game (index.html).
// usage: node tools/play.mjs '<json steps>' [query] [outDir]
//   step: { eval: "js using g = window.__game" } | { advance: seconds } | { wait: ms }
//         | { shot: "name", clip: [x, y, w, h] (fractions), scale: 0.5 }   cropped / downscaled screenshot
//         | { stats: "label", region: [x, y, w, h] (fractions) }          numbers instead of a screenshot:
//           mean luminance, contrast (std dev) and dark/bright pixel share of the rendered 3D frame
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
    if (s.shot) {
      const vp = page.viewport(), [cx, cy, cw, ch] = s.clip || [0, 0, 1, 1];
      const clip = { x: cx * vp.width, y: cy * vp.height, width: cw * vp.width, height: ch * vp.height, scale: s.scale || 1 };
      await page.screenshot({ path: `${out}/${s.shot}.png`, clip });
      console.log('shot', s.shot);
    }
    if (s.stats) {
      const r = await page.evaluate((region) => {
        const g = window.__game, gl = g.renderer.domElement;
        g.frame();
        const [rx, ry, rw, rh] = region || [0, 0, 1, 1];
        const w = Math.max(1, Math.round(gl.width * rw)), h = Math.max(1, Math.round(gl.height * rh));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x2 = c.getContext('2d');
        x2.drawImage(gl, gl.width * rx, gl.height * ry, w, h, 0, 0, w, h);
        const d = x2.getImageData(0, 0, w, h).data;
        let sum = 0, sq = 0, dark = 0, bright = 0;
        const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) {
          const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
          sum += l; sq += l * l; if (l < 0.04) dark++; if (l > 0.9) bright++;
        }
        const mean = sum / n;
        return { mean: +mean.toFixed(3), contrast: +Math.sqrt(Math.max(0, sq / n - mean * mean)).toFixed(3), dark: +(dark / n).toFixed(3), bright: +(bright / n).toFixed(3) };
      }, s.region);
      console.log('stats', s.stats, JSON.stringify(r));
    }
  } catch (e) { logs.push('step error: ' + e.message); }
}
if (logs.length) console.log('LOGS\n' + [...new Set(logs)].slice(0, 20).join('\n'));
await browser.close();
