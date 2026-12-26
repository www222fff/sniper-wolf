// Japanese infantry squad: pooled soldiers with bone-attached hit zones and a fire-and-move
// state machine (advance, kneel and fire at the slit, bayonet charge, thrust into the slit).
import * as THREE from 'three';
import { createSoldier, BONE_POS } from '../soldier/SoldierModel.js';
import { SoldierAnimator } from '../soldier/SoldierAnimator.js';
import { segSphere } from './wolves.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const V3 = THREE.Vector3;

const mid = (a, b, t = 0.5) => BONE_POS[a].map((v, i) => v + (BONE_POS[b][i] - v) * t);
/** [bone, model-space centre, radius, zone]; index 4 is the torso centre (broad phase, kill cam). */
const HIT_ZONES = [
  ['head', [0, 1.585, -0.01], 0.1, 'head'],
  ['neck', [0, 1.46, 0], 0.065, 'neck'],
  ['chest', [0.075, 1.3, -0.01], 0.12, 'chest'],
  ['chest', [-0.075, 1.3, -0.01], 0.12, 'chest'],
  ['chest', [0, 1.2, 0], 0.16, 'chest'],
  ['spine', [0, 1.04, 0], 0.15, 'body'],
  ['hips', [0, 0.88, 0], 0.17, 'body'],
];
for (const s of ['L', 'R']) {
  HIT_ZONES.push(
    ['upperArm' + s, mid('upperArm' + s, 'foreArm' + s), 0.06, 'arm'],
    ['foreArm' + s, mid('foreArm' + s, 'hand' + s), 0.05, 'arm'],
    ['thigh' + s, mid('thigh' + s, 'shin' + s), 0.08, 'leg'],
    ['shin' + s, mid('shin' + s, 'foot' + s), 0.06, 'leg'],
  );
}
const DAMAGE = { head: 3, neck: 3, chest: 3, body: 1.6, leg: 1, arm: 1 };

class SoldierAgent {
  constructor(index, scene, world) {
    this.index = index;
    this.kind = 'soldier';
    this.world = world;
    this.model = createSoldier();
    this.model.object.visible = false;
    scene.add(this.model.object);
    this.anim = new SoldierAnimator(this.model, { ground: world.height });
    this.zones = HIT_ZONES.map(([bone, c, r, zone]) => ({
      bone: this.model.bones[bone], local: new V3(c[0] - BONE_POS[bone][0], c[1] - BONE_POS[bone][1], c[2] - BONE_POS[bone][2]),
      r, zone, world: new V3(),
    }));
    this.active = false;
    this.state = 'idle';
    this.vel = new V3();
    this._prev = new V3();
    this._tmp = new V3();
  }

  get object() { return this.model.object; }

  spawn(pos, target, { mult = 1, seed = Math.random() } = {}) {
    const o = this.object, a = this.anim;
    o.position.set(pos.x, this.world.height(pos.x, pos.z), pos.z);
    const d = new V3().subVectors(target, o.position);
    a.yaw = Math.atan2(-d.x, -d.z) + (Math.random() - 0.5) * 0.5;
    o.rotation.y = a.yaw;
    a.revive();
    o.visible = true;
    this.active = true;
    this.hp = 3;
    this.mult = mult;
    this.seed = seed;
    this.target = target.clone();
    this.state = 'emerge';
    this.stateT = 0;
    this.time = 0;
    this.fireIn = 3 + seed * 6;
    this.chargeAt = 55 + seed * 35;
    this.wounded = false;
    this.alerted = false;
    this.slot = null;
    this.attackT = 1;
    this.hitIn = 0;
    this.deathT = 0;
    this.vel.set(0, 0, 0);
    this._prev.copy(o.position);
    this.updateZones();
  }

  get position() { return this.object.position; }
  get alive() { return this.active && this.state !== 'dead'; }

  updateZones() {
    this.object.updateMatrixWorld(true);
    for (const z of this.zones) z.bone.localToWorld(z.world.copy(z.local));
  }

  segmentHit(a, b, ahead = 0) {
    if (!this.alive) return null;
    const off = this._tmp.copy(this.vel).multiplyScalar(ahead);
    const c = new V3().copy(this.zones[4].world).add(off);
    if (segSphere(a, b, c, 1.3) < 0) return null;
    let best = null;
    for (const z of this.zones) {
      const t = segSphere(a, b, c.copy(z.world).add(off), z.r);
      if (t >= 0 && (!best || t < best.t)) best = { t, zone: z.zone, agent: this };
    }
    return best;
  }

  damage(zone, dir, mult = 1) {
    if (!this.alive) return false;
    this.hp -= DAMAGE[zone] * mult;
    if (this.hp <= 0) {
      this.slot = null;
      this.state = 'dead';
      this.stateT = 0;
      const right = new V3(1, 0, 0).applyQuaternion(this.object.quaternion);
      const fwd = new V3(0, 0, -1).applyQuaternion(this.object.quaternion);
      this.anim.die(right.dot(dir) > 0 ? 1 : -1);
      // a shot from the front knocks him onto his back more often than not
      this.anim.deathBack = fwd.dot(dir) < 0 ? Math.random() < 0.75 : Math.random() < 0.25;
      return true;
    }
    this.wounded = true;
    this.mult *= 0.85;
    this.setState('flee');
    return false;
  }

  setState(s) {
    if (s !== 'attack') this.slot = null;
    this.state = s; this.stateT = 0;
  }

  steer(dir, speed, ctx) {
    const o = this.object, a = this.anim;
    const avoid = new V3();
    for (const ob of this.world.obstacles.near(o.position.x, o.position.z, ctx.near)) {
      const dx = o.position.x - ob.x, dz = o.position.z - ob.z, d = Math.hypot(dx, dz) - ob.r;
      if (d < 2.5) avoid.x += (dx / (d + ob.r + 1e-3)) * (2.5 - d) * 0.7, avoid.z += (dz / (d + ob.r + 1e-3)) * (2.5 - d) * 0.7;
    }
    for (const other of ctx.pack) {
      if (other === this || !other.alive) continue;
      const dx = o.position.x - other.position.x, dz = o.position.z - other.position.z, d = Math.hypot(dx, dz);
      if (d < 2.5 && d > 1e-3) { avoid.x += (dx / d) * (2.5 - d) * 0.5; avoid.z += (dz / d) * (2.5 - d) * 0.5; }
    }
    const yawD = Math.atan2(-(dir.x + avoid.x), -(dir.z + avoid.z));
    const diff = wrap(yawD - a.yaw);
    a.turnRate = clamp(diff * 3, -2.4, 2.4);
    a.targetSpeed = speed * (1 - 0.6 * ss(0.5, 1.5, Math.abs(diff)));
  }

  face(p, dt, rate = 2.5) {
    const a = this.anim, o = this.object;
    const yawD = Math.atan2(-(p.x - o.position.x), -(p.z - o.position.z));
    a.yaw += clamp(wrap(yawD - a.yaw), -rate * dt, rate * dt);
    a.targetSpeed = 0;
    a.turnRate = 0;
  }

  update(dt, ctx) {
    if (!this.active || (this.state === 'dead' && this.anim.actionT > 4)) return;
    this.time += dt;
    this.stateT += dt;
    const o = this.object, a = this.anim;
    const toT = new V3().subVectors(this.target, o.position).setY(0);
    const dist = toT.length();
    toT.normalize();
    const perp = new V3(-toT.z, 0, toT.x);
    const m = this.mult;
    a.lookTarget = this.state === 'emerge' ? null : ctx.eye;

    switch (this.state) {
      case 'emerge': {
        a.stance = 'port';
        this.steer(toT, 1.5, ctx);
        if (this.stateT > 2 + this.seed * 2) this.setState('approach');
        break;
      }
      case 'approach': {
        a.stance = 'port';
        const weave = Math.sin(this.time * 0.25 + this.seed * 40) * Math.min(22, dist * 0.18);
        const carrot = toT.clone().multiplyScalar(25).addScaledVector(perp, weave).normalize();
        this.steer(carrot, (this.alerted ? 3.6 : 3.0) * m, ctx);
        if ((this.fireIn -= dt) <= 0 && dist < 240 && dist > this.chargeAt) {
          this.setState('shoot');
          this.shots = 1 + Math.floor(Math.random() * 3);
          this.shotT = 1.3 + Math.random() * 0.8;
          a.stance = Math.random() < 0.65 ? 'kneel' : 'aim';
          if (Math.random() < 0.3) ctx.onShout?.(this, 'ute');
        }
        if (dist < this.chargeAt) { this.setState('charge'); ctx.onShout?.(this, Math.random() < 0.5 ? 'totsugeki' : 'banzai'); }
        break;
      }
      case 'shoot': {
        this.face(ctx.eye, dt);
        if ((this.shotT -= dt) <= 0) {
          a.play('fire');
          ctx.onShoot?.(this, dist);
          if (--this.shots <= 0) { this.fireIn = 5 + Math.random() * 6; this.setState('approach'); this.anim.stance = 'port'; this.stateT = -0.6; }
          else this.shotT = 1.7 + Math.random() * 1.1;
        }
        break;
      }
      case 'charge': {
        a.stance = 'guard';
        const weave = Math.sin(this.time * 0.8 + this.seed * 10) * Math.min(4, dist * 0.1);
        const carrot = toT.clone().multiplyScalar(12).addScaledVector(perp, weave).normalize();
        this.steer(carrot, Math.min(6.4, (dist > 8 ? 5.8 : 2.5 + dist * 0.4) * m), ctx);
        if (dist < 1.6) { this.setState('attack'); a.targetSpeed = 0; }
        break;
      }
      case 'attack': {
        a.targetSpeed = 0;
        a.turnRate = 0;
        if (!this.slot) this.slot = ctx.claimSlot?.(this) ?? null;
        if (this.slot) {
          // step up under the slit and drive the bayonet through it
          a.stance = 'guard';
          const to = this._tmp.subVectors(this.slot.stand, o.position).setY(0);
          const d = to.length();
          if (d > 1e-4) o.position.addScaledVector(to, Math.min(d, 1.4 * dt) / d);
          o.position.y = this.world.height(o.position.x, o.position.z);
          const yawD = d > 0.35 ? Math.atan2(-to.x, -to.z) : Math.PI;
          a.yaw += clamp(wrap(yawD - a.yaw), -2.6 * dt, 2.6 * dt);
          if (d < 0.05 && (this.attackT -= dt) <= 0) {
            this.attackT = 1.7 + Math.random() * 0.8;
            a.play('thrust');
            this.hitIn = 0.28;
          }
          if (this.hitIn > 0 && (this.hitIn -= dt) <= 0) ctx.onAttack?.(this);
        } else {
          // no room at the slit: fire into it from close range
          a.stance = 'aim';
          this.face(ctx.eye, dt);
          if (dist > 4) this.setState('charge');
          if ((this.attackT -= dt) <= 0) {
            this.attackT = 2.2 + Math.random() * 1.2;
            a.play('fire');
            ctx.onShoot?.(this, dist);
          }
        }
        break;
      }
      case 'flee': {
        // wounded: fall back a few metres, then go to ground and return fire
        a.stance = 'port';
        const away = toT.clone().negate().addScaledVector(perp, Math.sin(this.seed * 9) * 0.6).normalize();
        this.steer(away, 4.2 * m, ctx);
        if (this.stateT > 1.6 + this.seed) {
          this.alerted = true;
          if (dist < this.chargeAt + 10) { this.setState('charge'); ctx.onShout?.(this, 'banzai'); }
          else { this.setState('shoot'); this.shots = 2; this.shotT = 1.5; a.stance = 'kneel'; }
        }
        break;
      }
      case 'dead':
        this.deathT += dt;
        break;
    }

    a.update(dt);
    this.vel.subVectors(o.position, this._prev).divideScalar(Math.max(dt, 1e-4));
    this._prev.copy(o.position);
    this.updateZones();
  }
}

export class SoldierSquad {
  constructor(scene, world, { count = 6, defer = false } = {}) {
    this.world = world; this._scene = scene;
    this.agents = [];
    if (!defer) for (let i = 0; i < count; i++) this.addOne();
    this.frustum = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this._s = new THREE.Sphere();
  }

  addOne() { const a = new SoldierAgent(this.agents.length, this._scene, this.world); this.agents.push(a); return a; }
  free() { return this.agents.find((a) => !a.active); }

  update(dt, ctx) { for (const a of this.agents) a.update(dt, ctx); }

  prepareRender(camera) {
    this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this._m);
    for (const a of this.agents) {
      if (!a.active) { a.object.visible = false; continue; }
      this._s.set(a.zones[4].world, 1.6);
      a.object.visible = this.frustum.intersectsSphere(this._s);
    }
  }

  hide(a) { a.active = false; a.object.visible = false; }
}
