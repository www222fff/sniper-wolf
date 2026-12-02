// Clicking the pause screen must request pointer lock again.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 800 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5173/index.html?capture'); await p.waitForFunction('window.__ready === true', { timeout: 90000 });
await p.evaluate(() => {
  const g = window.__game, c = g.renderer.domElement;
  window.__locks = 0;
  c.requestPointerLock = () => { window.__locks++; return Promise.resolve(); };
  g.start();
  document.dispatchEvent(new Event('pointerlockchange'));
});
const before = await p.evaluate(() => ({ paused: window.__game.G.paused, pauseShown: getComputedStyle(document.querySelector('.screen.pause')).display !== 'none', locks: window.__locks }));
await p.mouse.click(640, 400);
const after = await p.evaluate(() => window.__locks);
console.log(JSON.stringify({ before, locksAfterClick: after, errs }));
await b.close();
