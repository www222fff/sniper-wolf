// Real-time FPS of the game with a full pack on the field.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
for (const [w, h] of [[1280, 800], [1920, 1200]]) {
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setViewport({ width: w, height: h });
  await p.goto('http://localhost:5173/index.html?capture'); await p.waitForFunction('window.__ready === true', { timeout: 90000 });
  await p.evaluate(() => { const g = window.__game; g.start(); for (let i = 0; i < g.pack.agents.length; i++) g.place(i, 60 + (i % 8) * 25, (i % 2 ? 1 : -1) * 0.06 * i, 'approach'); });
  const measure = (label) => p.evaluate((label) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(label + ' ' + (n / 3).toFixed(1) + ' fps  calls ' + window.__game.stats().calls + '  tris ' + (window.__game.stats().triangles / 1e6).toFixed(2) + 'M'); }; requestAnimationFrame(f); }), label);
  await new Promise((r) => setTimeout(r, 1500));
  console.log(w + 'x' + h, await measure('hip   '));
  await p.evaluate(() => { const g = window.__game; g.aimAt(3); g.scope(true, 1); });
  await new Promise((r) => setTimeout(r, 600));
  console.log(w + 'x' + h, await measure('scope8'));
  await p.evaluate(() => { const g = window.__game; g.aimAt(1); g.scope(true, 2); });
  await new Promise((r) => setTimeout(r, 600));
  console.log(w + 'x' + h, await measure('scope16'));
  if (errs.length) console.log(errs.slice(0, 3));
  await p.close();
}
await b.close();
