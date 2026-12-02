// Renders viewer shots in local Chrome and prints quality metrics.
// usage: node tools/shoot.mjs '<json shots>' [outDir]
//   shot: { name, query, advance, action, actionAt, cam, w, h }
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const shots = JSON.parse(process.argv[2] || '[{"name":"three","query":"","advance":1}]');
const out = process.argv[3] || '/tmp/wolf';
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
try {
  for (const s of shots) {
    const page = await browser.newPage();
    await page.setViewport({ width: s.w || 1280, height: s.h || 800, deviceScaleFactor: 1 });
    const logs = [];
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
    const url = `http://localhost:5173/wolf.html?manual&capture&${s.query || ''}`;
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction('window.__ready === true', { timeout: 60000 }).catch(() => logs.push('timeout waiting for __ready'));
    const metrics = await page.evaluate(async (s) => {
      const v = window.__viewer;
      if (!v) return null;
      const res = {};
      if (s.preAdvance) res.pre = v.advance(s.preAdvance);
      if (s.action) {
        if (s.action === 'die') v.anim.die(1); else v.anim.play(s.action);
      }
      res.run = v.advance(s.advance ?? 1);
      if (s.cam) v.setCamera(s.cam);
      v.render();
      v.render();
      // rough GPU timing: render N frames
      const t0 = performance.now();
      const N = s.timing ? 30 : 0;
      for (let i = 0; i < N; i++) v.render();
      if (N) { const gl = v.renderer.getContext(); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      res.msPerFrame = N ? (performance.now() - t0) / N : null;
      res.stats = v.stats();
      return res;
    }, s);
    await page.screenshot({ path: `${out}/${s.name}.png` });
    console.log(JSON.stringify({ shot: s.name, metrics, logs: logs.slice(0, 8) }));
    await page.close();
  }
} finally {
  await browser.close();
}
