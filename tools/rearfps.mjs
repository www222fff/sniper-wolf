// Real-time FPS with two wolves reared up in the slit (worst-case fur fill).
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
const p = await b.newPage(); await p.setViewport({ width: 1920, height: 1200 });
await p.goto('http://localhost:5173/index.html?capture'); await p.waitForFunction('window.__ready === true', { timeout: 90000 });
await p.evaluate(() => { const g = window.__game; g.start(); g.P.health = 1e9; g.place(0, 14, 0.05, 'charge'); g.place(1, 16, -0.08, 'charge'); for (let i = 2; i < 8; i++) g.place(i, 60 + i * 20, 0.1 * i - 0.4, 'approach'); });
await new Promise((r) => setTimeout(r, 12000));
const r = await p.evaluate(() => new Promise((res) => { const g = window.__game; g.aim(0, -0.12); let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res({ fps: +(n / 3).toFixed(1), rearing: g.pack.agents.filter((a) => a.rearing).length, pr: g.renderer.getPixelRatio(), ...g.stats() }); }; requestAnimationFrame(f); }));
console.log(JSON.stringify(r));
await b.close();
