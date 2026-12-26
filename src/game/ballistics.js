// Point-mass ballistics: gravity + quadratic drag, rifle zeroed at 100 m.
import * as THREE from 'three';

export const MUZZLE_VELOCITY = 820;   // m/s
const DRAG = 0.00078;                 // 1/m, v drops ~20% over 300 m
const G = 9.81;
const SUBSTEP = 1 / 480;
const V3 = THREE.Vector3;

function stepState(p, v, dt) {
  const s = v.length();
  v.x -= DRAG * s * v.x * dt;
  v.y -= (DRAG * s * v.y + G) * dt;
  v.z -= DRAG * s * v.z * dt;
  p.addScaledVector(v, dt);
}

/** Elevation (rad) above the line of sight that brings the bullet back onto it at `range`. */
function zeroAngle(range, velocity = MUZZLE_VELOCITY) {
  let lo = 0, hi = 0.01;
  for (let it = 0; it < 40; it++) {
    const th = (lo + hi) / 2;
    const p = new V3(), v = new V3(0, Math.sin(th), -Math.cos(th)).multiplyScalar(velocity);
    while (-p.z < range) stepState(p, v, SUBSTEP);
    if (p.y < 0) lo = th; else hi = th;
  }
  return (lo + hi) / 2;
}

export class Ballistics {
  constructor({ height, pack, onHit, onGround }) {
    this.height = height;
    this.pack = pack;
    this.onHit = onHit;
    this.onGround = onGround;
    this.bullets = [];
    this.velocity = MUZZLE_VELOCITY;
    this.zero = zeroAngle(100);
    this._a = new V3();
  }

  /** Switch rifle: muzzle velocity drives drop / flight time; re-zero at 100 m. */
  setWeapon({ velocity } = {}) {
    if (!velocity || velocity === this.velocity) return;
    this.velocity = velocity;
    this.zero = zeroAngle(100, velocity);
  }

  launchVelocity(dir) {
    const right = new V3().crossVectors(dir, new V3(0, 1, 0)).normalize();
    return dir.clone().applyAxisAngle(right, this.zero).multiplyScalar(this.velocity);
  }

  fire(origin, dir) {
    const b = { pos: origin.clone(), vel: this.launchVelocity(dir), origin: origin.clone(), t: 0, alive: true, trail: [] };
    this.bullets.push(b);
    return b;
  }

  /**
   * Traces a shot without spawning it, extrapolating wolf motion by flight time.
   * @returns {{hit, zone, agent, time, point}|null}
   */
  predict(origin, dir, maxT = 1.5) {
    const p = origin.clone(), v = this.launchVelocity(dir), a = new V3();
    for (let t = 0; t < maxT; t += SUBSTEP * 4) {
      a.copy(p);
      stepState(p, v, SUBSTEP * 4);
      const h = this.pack.segmentHit(a, p, t);
      if (h) return { ...h, time: t, point: a.clone().lerp(p, h.t) };
      if (p.y < this.height(p.x, p.z)) return { ground: true, time: t, point: p.clone() };
    }
    return null;
  }

  step(dt) {
    for (const b of this.bullets) {
      if (!b.alive) continue;
      let left = dt;
      while (left > 0 && b.alive) {
        const h = Math.min(SUBSTEP, left);
        left -= h;
        this._a.copy(b.pos);
        stepState(b.pos, b.vel, h);
        b.t += h;
        const hit = this.pack.segmentHit(this._a, b.pos);
        if (hit) {
          b.alive = false;
          b.pos.lerpVectors(this._a, b.pos, hit.t);
          this.onHit(b, hit);
          break;
        }
        const gy = this.height(b.pos.x, b.pos.z);
        if (b.pos.y < gy) {
          b.alive = false;
          // refine the ground contact
          let lo = 0, hi = 1;
          const q = new V3();
          for (let it = 0; it < 12; it++) {
            const m = (lo + hi) / 2;
            q.lerpVectors(this._a, b.pos, m);
            if (q.y < this.height(q.x, q.z)) hi = m; else lo = m;
          }
          b.pos.lerpVectors(this._a, b.pos, hi);
          this.onGround(b);
          break;
        }
        if (b.t > 3) b.alive = false;
      }
    }
    this.bullets = this.bullets.filter((b) => b.alive);
  }

  clear() { this.bullets.length = 0; }
}
