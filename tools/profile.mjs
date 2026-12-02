import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
const p = await b.newPage(); await p.setViewport({ width: 1920, height: 1200 });
await p.goto('http://localhost:5173/index.html?capture'); await p.waitForFunction('window.__ready === true', { timeout: 90000 });
await p.evaluate(() => { const g = window.__game; g.start(); for (let i = 0; i < 8; i++) g.place(i, 60 + i * 25, (i % 2 ? 1 : -1) * 0.08 * i, 'approach'); });
await new Promise((r) => setTimeout(r, 1500));
const measure = () => p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2500) requestAnimationFrame(f); else res((n / 2.5).toFixed(1)); }; requestAnimationFrame(f); }));
const tests = {
  baseline: '',
  noSnowfall: `g.scene.traverse(o => { if (o.isPoints && o.geometry.attributes.position.count > 5000) o.visible = false; })`,
  noSky: `g.world.sky.visible = false`,
  noShadows: `g.renderer.shadowMap.enabled = false; g.scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); })`,
  noWolves: `g.pack.agents.forEach(a => a.wolf.object.visible = false); g.pack.prepareRender = () => {}`,
  noTrees: `g.scene.traverse(o => { if (o.isInstancedMesh && o.count > 1000) o.visible = false; })`,
};
const g0 = 'const g = window.__game;';
for (const [k, code] of Object.entries(tests)) {
  await p.reload(); await p.waitForFunction('window.__ready === true', { timeout: 90000 });
  await p.evaluate(() => { const g = window.__game; g.start(); for (let i = 0; i < 8; i++) g.place(i, 60 + i * 25, (i % 2 ? 1 : -1) * 0.08 * i, 'approach'); });
  if (code) await p.evaluate(g0 + code);
  await new Promise((r) => setTimeout(r, 1200));
  console.log(k.padEnd(12), await measure());
}
await b.close();
