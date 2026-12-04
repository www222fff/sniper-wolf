// Real browser touch dispatch via CDP (desktop Chrome emulating a phone).
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const viewport = (width, height) => page.setViewport({ width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 2, isLandscape: width > height });
  await viewport(390, 844);
  const client = await page.createCDPSession();
  const touch = (type, ...touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  const point = (selector, id = 1) => page.$eval(selector, (el, id) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) throw new Error(`Not visible: ${el.outerHTML}`);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, id };
  }, id);
  const action = (name, id) => point(`[data-action="${name}"]`, id);
  const tap = async (pt) => {
    const p = await pt;
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return { button: el?.closest('button')?.outerHTML, width: innerWidth, height: innerHeight,
        scale: visualViewport.scale, vw: visualViewport.width };
    }, p);
    assert(hit.button, `Tap missed button at ${JSON.stringify(p)}: ${JSON.stringify(hit)}`);
    await touch('touchStart', p);
    await touch('touchEnd');
  };
  const read = () => page.evaluate(() => {
    const { P, G, kc, camera, audio } = window.__game;
    return { yaw: P.yaw, pitch: P.pitch, viewX: -camera.matrixWorld.elements[8], shots: P.shots, shift: P.shift,
      zoom: P.zoomI, mag: P.mag, paused: G.paused, mode: G.mode, replay: kc.active, locks: window.lockAttempts,
      audio: audio.ctx?.state, muted: audio.muted, playingCues: audio.sources.size, t: G.time };
  });
  await page.evaluateOnNewDocument(() => {
    window.lockAttempts = 0;
    window.touchTrace = [];
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) document.addEventListener(type, (e) => {
      window.touchTrace.push([type, e.pointerId, e.button, e.target.dataset?.action || e.target.className, window.__game?.G.paused]);
    });
    HTMLCanvasElement.prototype.requestPointerLock = () => { window.lockAttempts++; };
  });
  const url = process.env.GAME_URL || 'http://localhost:5173/';
  await page.goto(`${url}?manual&killcam`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true');
  await tap(point('.title .start'));
  await page.waitForFunction(() => window.__game.audio.ctx?.state === 'running');
  await page.evaluate(() => window.__game.audio.ready);
  assert.equal((await read()).locks, 0);
  assert.equal((await read()).mode, 'playing');
  assert.equal(await page.evaluate(() => window.__game.stats().mobileQuality), true);

  const aim = { x: 175, y: 430, id: 1 };
  await tap(action('scope', 2));
  await tap(action('zoom', 2));
  assert.equal((await read()).zoom, 2);
  await page.evaluate(() => window.__game.advance(0.35));
  const breath = await action('breath', 2);
  let before = await read();
  await touch('touchStart', aim);
  await touch('touchStart', aim, breath);
  const moved = { ...aim, x: aim.x + 55, y: aim.y - 20 };
  await touch('touchMove', moved, breath);
  const after = await read();
  assert(after.yaw < before.yaw && after.pitch > before.pitch, 'right and upward drag aim right and upward');
  assert(after.viewX > before.viewX, 'view and shot ray must update before the next animation frame');
  assert.equal(after.shift, true);
  await touch('touchStart', moved, breath, await action('fire', 3));
  assert.equal((await read()).shots, 1, 'fire works while aim and breath are both held');
  await touch('touchCancel');
  assert.equal((await read()).shift, false);

  await page.evaluate(() => window.__game.advance(1.7));
  await tap(action('reload', 2));
  assert(await page.evaluate(() => window.__game.rifle.state.reload >= 0));
  await page.evaluate(() => window.__game.advance(4.5));
  assert.equal((await read()).mag, 5);

  await touch('touchStart', await action('breath', 5));
  await viewport(844, 390);
  await page.waitForFunction(() => innerWidth > innerHeight && !window.__game.P.shift);
  await touch('touchCancel');
  await tap(action('pause'));
  before = await read();
  await page.evaluate(() => window.__game.advance(2));
  const paused = await read();
  assert(paused.paused && paused.t === before.t && paused.playingCues === 0, JSON.stringify({ before, paused, trace: await page.evaluate(() => window.touchTrace.slice(-9)) }));
  await tap(point('.pause .mute'));
  assert((await read()).muted && (await read()).paused);
  await tap(point('.pause .mute'));
  await tap(point('.pause .start:not(.mute)'));
  assert(!(await read()).paused);

  const prediction = await page.evaluate(() => {
    const g = window.__game;
    const agent = g.place(8, 92, 0, 'shoot');
    agent.shotT = 99;
    agent.anim.stance = 'aim';
    g.advance(0.8);
    g.aimAt(8, 0);
    g.camera.rotation.set(g.P.pitch, g.P.yaw, 0, 'YXZ');
    const dir = g.camera.getWorldDirection(g.camera.position.clone());
    const hit = g.ballistics.predict(g.camera.position, dir);
    return { agent: hit?.agent?.kind, zone: hit?.zone, busy: g.rifle.busy };
  });
  assert.equal(prediction.agent, 'soldier', JSON.stringify(prediction));
  await tap(action('fire'));
  assert((await read()).replay, 'a distant soldier hit enters replay');
  const shotCount = (await read()).shots;
  await tap(action('skip'));
  assert.equal((await read()).replay, false);
  assert.equal((await read()).shots, shotCount, 'skip must not fire');
  await page.evaluate(() => window.__game.advance(0.6));
  assert(await page.evaluate(() => window.__game.P.hits > 0), 'the soldier is hittable');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-landscape.png` });

  await viewport(390, 844);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  assert((await read()).paused, 'backgrounding pauses the game');
  await tap(point('.pause .start:not(.mute)'));
  assert(!(await read()).paused);
  await page.evaluate(() => {
    const g = window.__game;
    g.place(8, 53, 0, 'shoot').shotT = 99;
    g.place(1, 42, -0.035, 'pause').pauseLen = 99;
    g.aimAt(8);
    g.scope(true, 1);
    g.advance(0.5);
  });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}-portrait.png` });
  await page.evaluate(() => {
    const g = window.__game;
    g.P.health = 1;
    const a = g.place(8, 24, 0, 'shoot');
    a.shotT = 0; a.shots = 1; a.anim.stance = 'aim';
    const random = Math.random;
    Math.random = () => 0.001;
    try { g.advance(0.25); } finally { Math.random = random; }
  });
  assert.equal((await read()).mode, 'over');
  await page.waitForSelector('.over .start', { visible: true });
  await tap(point('.over .start'));
  const restarted = await read();
  assert(restarted.mode === 'playing' && restarted.mag === 5 && restarted.shots === 0 && restarted.audio === 'running');
  assert(await page.evaluate(() => window.__game.audio.sources.size === 0 && !window.__game.rifle.busy));
  assert.equal((await read()).locks, 0);
  assert.deepEqual(errors, []);
  console.log('Touch: multi-pointer aim/fire/breath, scope/zoom/reload, rotate, pause/mute/audio, soldier hit/replay, restart, and no pointer lock');
} finally {
  await browser.close();
}
