// Compare frame-time and draw-call budgets with a full mixed roster.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
try {
for (const mobile of [false, true]) {
  const [w, h] = (process.env.SIZE || '1280x800').split('x').map(Number);
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setViewport({ width: w, height: h });
  await p.goto(`${process.env.GAME_URL || 'http://localhost:5173/'}?manual&capture&fixedres${mobile ? '&mobile' : ''}`);
  await p.waitForFunction('window.__ready === true', { timeout: 90000 });
  const measure = (label) => p.evaluate(async (label) => {
    const g = window.__game;
    g.start();
    for (let i = 0; i < g.pack.agents.length; i++) {
      const a = g.place(i, 88 + (i % 7) * 18, (i % 2 ? 1 : -1) * (i % 7) * 0.045, i < 8 ? 'pause' : 'shoot');
      a.pauseLen = a.shotT = 99;
    }
    if (label === 'scope16') { g.aimAt(0); g.scope(true, 2); }
    for (let i = 0; i < 28; i++) g.frame();
    if (label === 'replay') {
      const a = g.pack.agents[0];
      Object.assign(g.kc, { active: true, phase: 'after', t: -10, agent: a });
      g.kc.center.copy(a.zones[4].world);
    }
    for (let i = 0; i < 12; i++) { await new Promise(requestAnimationFrame); g.frame(); }
    const samples = [];
    let calls = 0, triangles = 0;
    let prev = await new Promise(requestAnimationFrame);
    for (let i = 0; i < 110; i++) {
      g.frame();
      const { calls: c, triangles: tr } = g.stats();
      calls += c; triangles += tr;
      const time = await new Promise(requestAnimationFrame);
      samples.push(time - prev);
      prev = time;
    }
    return { label, p95ms: +samples.sort((a, b) => a - b)[104].toFixed(1), calls: Math.round(calls / 110), trianglesM: +(triangles / 110 / 1e6).toFixed(2) };
  }, label);
  for (const label of ['hip', 'scope16', 'replay']) console.log(`${w}×${h} ${mobile ? 'mobile preset' : 'desktop preset'}`, await measure(label));
  assert.deepEqual(errs, []);
  await p.close();
}
} finally {
  await b.close();
}
