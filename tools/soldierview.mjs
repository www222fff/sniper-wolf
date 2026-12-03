// Renders soldier poses from the dev viewer to /tmp/sv_<name>.png.
//   node tools/soldierview.mjs '<js steps>' name [dx,y,dz]
// e.g. node tools/soldierview.mjs "v.set('port',3.2); v.advance(1.3)" jog
import puppeteer from 'puppeteer-core';
const [steps, name = 'shot', cam = '2.6,1.3,-2.6'] = process.argv.slice(2);
const c = cam.split(',').map(Number);
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setViewport({ width: 700, height: 700 });
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
await page.goto('http://localhost:5173/soldier.html?manual', { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 30000 });
await page.evaluate(`(() => { const v = window.__viewer; ${steps}; v.view(${c.join(',')}); })()`);
await page.screenshot({ path: `/tmp/sv_${name}.png` });
await browser.close();
