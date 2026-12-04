// Fixed-step verification of pooled rigs and nearby versus distant fur.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  await page.goto(`${process.env.GAME_URL || 'http://localhost:5173/'}?manual&capture`);
  await page.waitForFunction('window.__ready === true');
  const result = await page.evaluate(() => {
    const g = window.__game, soldier = g.place(8, 25), wolf = g.place(0, 25);
    const V = g.camera.position.constructor;
    const slope = (x, z) => 0.035 * z + 0.045 * x;
    let boots = 0, paws = 0, bootError = 0, pawError = 0, handError = 0;
    soldier.anim.ground = wolf.anim.ground = slope;
    soldier.anim.onFootPlant = (side) => {
      const { x, y, z } = soldier.model.bones['foot' + side].localToWorld(new V(0, -0.077, 0));
      bootError = Math.max(bootError, Math.abs(y - slope(x, z)));
      boots++;
    };
    wolf.anim.onFootPlant = (_, { x, y, z }) => {
      pawError = Math.max(pawError, Math.abs(y - slope(x, z) - 0.045));
      paws++;
    };
    soldier.anim.targetSpeed = wolf.anim.targetSpeed = 3.1;
    const inspect = () => {
      const { bones, rifle } = soldier.model;
      const support = rifle.worldToLocal(bones.handL.getWorldPosition(new V()));
      const trigger = rifle.worldToLocal(bones.handR.getWorldPosition(new V()));
      handError = Math.max(handError, Math.abs(support.x), Math.abs(support.y + 0.012), trigger.distanceTo(new V(0, -0.02, 0.03)));
    };
    for (let i = 0; i < 160; i++) {
      soldier.anim.update(1 / 60);
      wolf.anim.update(1 / 60);
      inspect();
    }
    // Independent facing oracle from the heel-to-toe geometry: the nose of a boot is on -Z.
    const foot = soldier.model.bones.footR;
    const heel = foot.localToWorld(new V(0, -0.077, 0.07));
    const toe = foot.localToWorld(new V(0, -0.077, -0.16));
    const travel = toe.sub(heel).setY(0).normalize().dot(soldier.anim.heading);
    for (const stance of ['aim', 'kneel', 'guard']) {
      soldier.anim.stance = stance;
      soldier.anim.targetSpeed = 0;
      if (stance === 'guard') soldier.anim.play('thrust');
      for (let i = 0; i < 90; i++) {
        soldier.anim.update(1 / 60);
        inspect();
      }
    }
    wolf.anim.weights.howl = 1;
    wolf.anim.tail[0].vx = 10;
    wolf.anim.reachDrop = 1;
    wolf.anim.revive();
    soldier.anim.die(1);
    for (let i = 0; i < 94; i++) soldier.anim.update(1 / 60);
    const landed = soldier.anim.landed;
    soldier.anim.revive();
    const reset = wolf.anim.weights.howl === 0 && wolf.anim.tail[0].vx === 0 && wolf.anim.reachDrop === 0 &&
      soldier.model.rifle.parent === soldier.model.bones.chest && soldier.model.mesh.rotation.x === 0;
    const renderCamera = g.kc.cam;
    const p = wolf.object.position;
    renderCamera.position.set(p.x + 2, 1, p.z - 1);
    wolf.wolf.update(renderCamera);
    const nearShells = wolf.wolf.shells.filter((s) => s.visible).length;
    renderCamera.position.set(p.x + 150, 1, p.z);
    wolf.wolf.update(renderCamera);
    const farShells = wolf.wolf.shells.filter((s) => s.visible).length;
    return { boots, paws, bootError, pawError, handError, travel, reset, landed, nearShells, farShells };
  });
  assert(result.boots >= 4 && result.paws >= 8, JSON.stringify(result));
  assert(result.bootError < 0.035 && result.pawError < 0.001 && result.travel > 0.9, JSON.stringify(result));
  assert(result.handError < 0.018 && result.reset && result.landed, JSON.stringify(result));
  assert(result.nearShells > 0 && result.farShells === 0, JSON.stringify(result));
  console.log('Character rig and fur LOD checks:', result);
} finally {
  await browser.close();
}
