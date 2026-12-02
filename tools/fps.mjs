import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
for (const [w, h, q] of [[1280, 800, ''], [1920, 1200, ''], [1920, 1200, 'mode=%E7%BB%95%E5%9C%88%E5%A5%94%E8%B7%91&speed=9']]) {
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('requestfailed', (r) => errs.push('fail ' + r.url()));
  p.on('response', (r) => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
  await p.setViewport({ width: w, height: h });
  await p.goto('http://localhost:5173/wolf.html?' + q); await p.waitForFunction('window.__ready === true', { timeout: 60000 });
  await new Promise((r) => setTimeout(r, 2000));
  const r = await p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 4000) requestAnimationFrame(f); else res({ fps: n / ((performance.now() - t0) / 1000) }); }; requestAnimationFrame(f); }));
  console.log(w + 'x' + h, q || 'idle', 'fps', r.fps.toFixed(1), errs.join(' | '));
  await p.close();
}
await b.close();
