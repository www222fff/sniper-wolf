// Close-up frames of the wolf death in the viewer (to /tmp/dv_<t>.png):
//   CAM=dx,y,dz node tools/deathview.mjs <side ±1> <speed m/s> <times...>
import puppeteer from 'puppeteer-core';
const [side, speed, ...times] = process.argv.slice(2).map(Number);
const cam = (process.env.CAM || '2.2,0.9,1.4').split(',').map(Number);
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 600 });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:5173/wolf.html?capture&manual&snow=0&speed=${speed}${speed ? '&mode=绕圈' : ''}`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 90000 });
await page.evaluate(() => window.__viewer.advance(2));
await page.evaluate((s) => window.__viewer.anim.die(s), side);
let prev = 0;
for (const t of times) {
  await page.evaluate((d, c) => { const v = window.__viewer; v.advance(d); const w = v.wolf.bones.chest.getWorldPosition(new v.camera.position.constructor()); v.controls.target.copy(w); v.camera.position.set(w.x + c[0], c[1], w.z + c[2]); v.render(); }, t - prev, cam);
  prev = t;
  await page.screenshot({ path: `/tmp/dv_${t}.png` });
}
await browser.close();
