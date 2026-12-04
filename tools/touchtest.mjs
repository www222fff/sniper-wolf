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
  const checkLayout = async (width, height) => {
    const scope = await action('scope'), fire = await action('fire'), stick = await point('.stick');
    assert(scope.x > width * 0.75 && Math.abs(scope.y - height / 2) <= 1, 'scope must be at the right edge, vertically centered');
    assert(fire.x < width * 0.25 && Math.abs(fire.x - stick.x) <= 1 && fire.y < stick.y, 'fire must be directly above the left joystick');
  };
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
    return { yaw: P.yaw, pitch: P.pitch, viewX: -camera.matrixWorld.elements[8], x: camera.position.x, z: camera.position.z,
      shots: P.shots, shift: P.shift, scoped: P.scoped,
      zoom: P.zoomI, mag: P.mag, paused: G.paused, mode: G.mode, replay: kc.active, locks: window.lockAttempts,
      audio: audio.ctx?.state, muted: audio.muted, playingCues: audio.sources.size, t: G.time };
  });
  await page.evaluateOnNewDocument(() => {
    window.lockAttempts = 0;
    window.touchTrace = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click']) document.addEventListener(type, (e) => {
      window.touchTrace.push([type, e.pointerId, e.button, e.target.dataset?.action || e.target.className || e.target.tagName, e.clientX, e.clientY]);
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

  assert.equal(await page.$('[data-action="zoom"], [data-action="reload"]'), null);
  await checkLayout(390, 844);
  const aim = { x: 255, y: 430, id: 1 };
  const scope = await action('scope', 2);
  const stick = await point('.stick', 4);
  const moving = { ...stick, x: stick.x + 23, y: stick.y - 22 };
  let before = await read();
  await touch('touchStart', stick);
  await touch('touchMove', moving);
  await page.evaluate(() => window.__game.advance(0.12));
  const movedPlayer = await read();
  assert(movedPlayer.x > before.x + 0.1 && movedPlayer.z < before.z - 0.1, 'right and up move +X and -Z at the default view');
  await touch('touchStart', moving, scope);
  await page.evaluate(() => window.__game.advance(0.4));
  assert((await read()).scoped && (await read()).zoom === 1);
  await touch('touchStart', moving, scope, aim);
  before = await read();
  const moved = { ...aim, x: aim.x + 55, y: aim.y - 20 };
  await touch('touchMove', moving, scope, moved);
  await page.waitForFunction((yaw) => window.__game.P.yaw !== yaw, { timeout: 1500 }, before.yaw);
  const after = await read();
  assert(after.yaw < before.yaw - 0.065 && after.pitch > before.pitch, `scoped aim did not respond: ${JSON.stringify({ before, after, trace: await page.evaluate(() => window.touchTrace.slice(-12)) })}`);
  assert(after.viewX > before.viewX, 'view and shot ray must update before the next animation frame');
  await touch('touchStart', moving, scope, moved, await action('fire', 3));
  assert.equal((await read()).shots, 1, 'fire works while moving, aiming and holding scope');
  await touch('touchCancel');
  const released = await read();
  assert.equal(released.scoped, false);
  await page.evaluate(() => window.__game.advance(1.2));
  assert.equal((await read()).x, released.x, 'cancel stops joystick movement');

  await touch('touchStart', scope);
  const preDrag = await read();
  const draggedScope = { ...scope, x: scope.x - 26, y: scope.y + 12 };
  await touch('touchMove', draggedScope);
  await page.waitForFunction((yaw) => window.__game.P.yaw > yaw, { timeout: 1500 }, preDrag.yaw);
  assert((await read()).scoped && (await read()).shots === 1, 'dragging the scope aims without firing');
  await touch('touchStart', draggedScope, await action('fire', 3));
  assert((await read()).scoped && (await read()).shots === 2, 'left fire works while right thumb holds scope');
  await touch('touchEnd');
  assert.equal((await read()).scoped, false);
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => window.__game.advance(1.15));
    await tap(action('fire'));
  }
  assert.equal((await read()).shots, 7);
  assert.equal((await read()).mag, 5);
  assert(await page.$('.ammo-infinity'));

  await touch('touchStart', await action('scope', 5));
  await viewport(844, 390);
  await page.waitForFunction(() => innerWidth > innerHeight && !window.__game.P.scoped);
  await touch('touchCancel');
  await checkLayout(844, 390);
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
    g.start();
    g.aim(0, -0.5);
    g.frame();
    g.fire();
    if (g.ballistics.bullets.length !== 0 || g.P.shots !== 1) throw new Error('Bunker wall did not stop the shot');
    g.start();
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
  console.log('Touch: layout in both orientations, left fire + right hold/drag scope, unlimited rounds, pause/audio, hit/replay and restart');
} finally {
  await browser.close();
}
