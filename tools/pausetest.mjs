// Desktop pointer-lock recovery, and a regression check for input/audio across pause.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--use-angle=metal'] });
try {
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 800 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(process.env.GAME_URL || 'http://localhost:5173/');
  await p.waitForFunction('window.__ready === true', { timeout: 90000 });
  await p.evaluate(() => {
    const c = window.__game.renderer.domElement;
    window.__locks = 0;
    window.__locked = false;
    Object.defineProperty(document, 'pointerLockElement', { get: () => window.__locked ? c : null });
    c.requestPointerLock = () => {
      window.__locks++;
      window.__locked = true;
      document.dispatchEvent(new Event('pointerlockchange'));
      return Promise.resolve();
    };
  });
  await p.keyboard.press('m');
  await p.click('.title .start');
  await p.waitForFunction(() => window.__game.audio.ctx?.state === 'running');
  assert.equal(await p.evaluate(() => window.__game.audio.master.gain.value), 0);
  await p.keyboard.press('m');
  await p.mouse.down({ button: 'right' });
  await p.keyboard.down('Shift');
  assert(await p.evaluate(() => window.__game.P.scoped && window.__game.P.shift));
  await p.evaluate(() => {
    window.__locked = false;
    document.dispatchEvent(new Event('pointerlockchange'));
  });
  const paused = await p.evaluate(() => {
    const { P, G, audio } = window.__game;
    return G.paused && audio.paused && !P.scoped && !P.shift && window.__locks === 1;
  });
  assert(paused);
  await p.mouse.up({ button: 'right' });
  await p.keyboard.up('Shift');
  await p.click('.pause .start:not(.mute)');
  assert(await p.evaluate(() => !window.__game.G.paused && window.__locks === 2));
  assert.deepEqual(errs, []);
  console.log('Desktop: pointer-lock start and recovery, mute before start, scopes and breath cleared on pause');
} finally {
  await b.close();
}
