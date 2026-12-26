// First-person bolt-action rifle with scope. Rendered in its own scene/pass so it never
// clips into the bunker. Local frame: scope axis is the -z axis through the origin.
import * as THREE from 'three';

const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const BORE_Y = -0.05;

function woodTexture() {
  const W = 1024, H = 128, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const rnd = new Float32Array(4096).map(() => Math.random());
  const n1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return rnd[i & 4095] * (1 - u) + rnd[(i + 1) & 4095] * u; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const warp = n1(x * 0.01 + y * 0.003) * 9 + n1(x * 0.05) * 2;
    const ring = Math.sin((y + warp) * 0.75 + n1(x * 0.004) * 6);
    const fine = n1(x * 0.9 + y * 37) * 0.15;
    const v = 0.55 + 0.25 * ss(-0.2, 1, ring) + fine;
    const o = (y * W + x) * 4;
    img.data[o] = 92 * v + 26; img.data[o + 1] = 60 * v + 16; img.data[o + 2] = 38 * v + 9; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function lathe(profile, seg = 32) {
  return new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(-Math.PI / 2);
}

function flashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,245,220,1)'); gr.addColorStop(0.25, 'rgba(255,190,90,0.8)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.random() * 0.4;
    g.strokeStyle = 'rgba(255,210,140,0.7)'; g.lineWidth = 3 + Math.random() * 3;
    g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * 62, 64 + Math.sin(a) * 62); g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

export function createRifle(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  scene.add(camera);

  // night environment: dark sky dome with a warm lantern patch, for metal reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0a1222, side: THREE.BackSide })));
  const warm = new THREE.Mesh(new THREE.SphereGeometry(1.4, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.2, 1) }));
  warm.position.set(-5, 3, 6);
  const cold = new THREE.Mesh(new THREE.PlaneGeometry(14, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.65, 1.1), side: THREE.DoubleSide }));
  cold.position.set(0, 0.5, -8);
  envScene.add(warm, cold);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.55;

  const lantern = new THREE.PointLight(0xffa257, 2.4, 4, 1.5);
  lantern.position.set(-0.9, 0.55, 1.2);
  const moonFill = new THREE.DirectionalLight(0x9fb4ff, 0.9);
  moonFill.position.set(0.3, 1, -1.2);
  const flashLight = new THREE.PointLight(0xffc27a, 0, 3, 2);
  flashLight.position.set(0, BORE_Y, -1.05);
  scene.add(new THREE.HemisphereLight(0x46557a, 0x5a3e26, 0.65));

  const rifle = new THREE.Group();
  camera.add(rifle);
  camera.add(lantern, moonFill);
  rifle.add(flashLight);

  const steel = new THREE.MeshPhysicalMaterial({ color: 0x23272c, metalness: 0.92, roughness: 0.38, clearcoat: 0.1, clearcoatRoughness: 0.4 });
  const black = new THREE.MeshPhysicalMaterial({ color: 0x1a1b1e, metalness: 0.5, roughness: 0.47, clearcoat: 0.05, clearcoatRoughness: 0.6 });
  const wood = new THREE.MeshPhysicalMaterial({ map: woodTexture(), roughness: 0.56, clearcoat: 0.28, clearcoatRoughness: 0.38 });
  const lens = new THREE.MeshPhysicalMaterial({ color: 0x06121c, metalness: 0.2, roughness: 0.04, clearcoat: 1, emissive: 0x081c2c, emissiveIntensity: 0.6 });
  const brass = new THREE.MeshPhysicalMaterial({ color: 0xc9a254, metalness: 1, roughness: 0.28 });

  // scope: ocular bell, tube, objective bell
  const scope = new THREE.Mesh(lathe([
    [0.0, 0.055], [0.019, 0.055], [0.021, 0.064], [0.021, 0.12], [0.0135, 0.15], [0.0127, 0.152],
    [0.0127, 0.29], [0.016, 0.31], [0.025, 0.35], [0.026, 0.40], [0.023, 0.402], [0.0, 0.402],
  ].map(([r, z]) => [r, z])), black);
  rifle.add(scope);
  const lensFront = new THREE.Mesh(new THREE.CircleGeometry(0.022, 32), lens);
  lensFront.position.z = -0.4015;
  lensFront.rotation.y = Math.PI;
  rifle.add(lensFront);
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.024, 20), black);
  turret.position.set(0, 0.022, -0.215);
  const turretR = turret.clone();
  turretR.rotation.z = Math.PI / 2;
  turretR.position.set(0.022, 0, -0.215);
  rifle.add(turret, turretR);
  for (const z of [-0.165, -0.27]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0138, 0.0035, 8, 24), steel);
    ring.position.z = z;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.014), steel);
    foot.position.set(0, -0.028, z);
    rifle.add(ring, foot);
  }

  // receiver, barrel, muzzle brake
  const receiver = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.24, 24).rotateX(Math.PI / 2), steel);
  receiver.position.set(0, BORE_Y, -0.215);
  rifle.add(receiver);
  const barrel = new THREE.Mesh(lathe([[0.011, 0.33], [0.0105, 0.4], [0.0088, 0.96], [0, 0.96]], 20), steel);
  barrel.position.y = BORE_Y;
  rifle.add(barrel);
  const brake = new THREE.Mesh(lathe([[0.0125, 0.955], [0.0125, 1.01], [0.006, 1.012], [0, 1.012]], 20), steel);
  brake.position.y = BORE_Y;
  rifle.add(brake);

  // bolt (rotates about the bore, slides back)
  const bolt = new THREE.Group();
  bolt.position.set(0, BORE_Y, -0.11);
  const boltBody = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.09, 16).rotateX(Math.PI / 2), steel);
  boltBody.position.z = 0.02;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.055, 10), steel);
  arm.rotation.z = Math.PI / 2 + 0.35;
  arm.position.set(0.027, -0.01, 0.04);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 16, 12), steel);
  knob.position.set(0.052, -0.02, 0.04);
  bolt.add(boltBody, arm, knob);
  rifle.add(bolt);

  // walnut stock: extruded side profile (X forward, Y up), rotated so X -> -z
  const S = new THREE.Shape();
  const prof = [
    [-0.32, -0.04], [-0.33, -0.18], [-0.06, -0.12], [0.02, -0.145], [0.06, -0.1], [0.15, -0.085],
    [0.62, -0.075], [0.645, -0.062], [0.63, -0.05], [0.15, -0.056], [0.04, -0.052], [-0.03, -0.045],
  ];
  S.moveTo(...prof[0]);
  for (const p of prof.slice(1)) S.lineTo(...p);
  S.closePath();
  const stockGeo = new THREE.ExtrudeGeometry(S, { depth: 0.032, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.006, bevelSegments: 3, curveSegments: 4 });
  stockGeo.translate(0, 0, -0.016).rotateY(Math.PI / 2);
  // planar UVs along the grain
  {
    const p = stockGeo.attributes.position, uv = stockGeo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, -p.getZ(i) * 1.1 + 0.3, p.getY(i) * 4 + p.getX(i) * 2);
  }
  const stock = new THREE.Mesh(stockGeo, wood);
  rifle.add(stock);
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.145, 0.012), black);
  butt.position.set(0, -0.11, 0.326);
  butt.rotation.x = -0.07;
  rifle.add(butt);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0032, 6, 20, Math.PI), steel);
  guard.rotation.set(0, Math.PI / 2, Math.PI);
  guard.position.set(0, -0.09, -0.11);
  const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.02, 0.006), steel);
  trigger.position.set(0, -0.092, -0.108);
  trigger.rotation.x = 0.3;
  const floorplate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.006, 0.08), steel);
  floorplate.position.set(0, -0.09, -0.19);
  rifle.add(guard, trigger, floorplate);

  // gloved hands and parka sleeves (rifle-local, so they follow recoil and poses)
  const glove = new THREE.MeshPhysicalMaterial({ color: 0x5a4a3a, roughness: 0.7, sheen: 0.4, sheenRoughness: 0.7, sheenColor: new THREE.Color(0.35, 0.33, 0.3) });
  const sleeve = new THREE.MeshPhysicalMaterial({ color: 0x3d4535, roughness: 0.88, sheen: 0.45, sheenRoughness: 0.8, sheenColor: new THREE.Color(0.3, 0.33, 0.28) });
  const _up = new THREE.Vector3(0, 1, 0);
  const limb = (a, b, r, mat, parent = rifle) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, d.length(), 6, 14), mat);
    m.position.copy(A).addScaledVector(d, 0.5).sub(parent.position);
    m.quaternion.setFromUnitVectors(_up, d.normalize());
    parent.add(m);
    return m;
  };
  const blob = (p, sc, mat, rot = [0, 0, 0], parent = rifle) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat);
    m.position.set(...p).sub(parent.position); m.scale.set(...sc); m.rotation.set(...rot);
    parent.add(m);
    return m;
  };
  // left (support) hand cradling the fore-end palm up: fingers wrap the far right side, thumb
  // lies along the near left side pointing at the muzzle
  blob([0.004, -0.098, -0.43], [0.03, 0.02, 0.05], glove, [0, 0, 0.35]);
  for (const [i, z] of [-0.452, -0.437, -0.421, -0.405].entries()) {
    limb([0.024, -0.094, z], [0.031, -0.066, z + 0.004], 0.0088 - i * 0.0004, glove);
    limb([0.031, -0.066, z + 0.004], [0.019, -0.05 - i * 0.001, z + 0.008], 0.008 - i * 0.0004, glove);
  }
  limb([-0.021, -0.1, -0.41], [-0.027, -0.072, -0.446], 0.0092, glove);
  // forearm runs down and left to the elbow, tucked in at the chest
  limb([-0.004, -0.112, -0.39], [-0.12, -0.2, -0.27], 0.029, glove);
  limb([-0.1, -0.185, -0.29], [-0.3, -0.34, -0.02], 0.047, sleeve);
  limb([-0.3, -0.34, -0.02], [-0.36, -0.6, 0.12], 0.055, sleeve);
  // firing hand on the grip: fist around the wrist of the stock, index finger on the trigger.
  // It is its own group, pivoting at the fist, so it can leave the grip to work the bolt.
  const GRIP = new THREE.Vector3(0.006, -0.116, -0.036);
  const hand = new THREE.Group();
  hand.position.copy(GRIP);
  rifle.add(hand);
  blob([0.006, -0.116, -0.036], [0.031, 0.036, 0.04], glove, [0.35, 0, 0], hand);
  // trigger finger and thumb curl into the fist while the hand holds the bolt
  const curl = [
    limb([0.012, -0.102, -0.068], [0.004, -0.095, -0.102], 0.0075, glove, hand),
    limb([0.022, -0.082, -0.026], [-0.008, -0.066, -0.058], 0.009, glove, hand),
  ].map((m) => ({ m, p: m.position.clone() }));
  limb([0.016, -0.135, -0.012], [0.14, -0.3, 0.2], 0.033, glove, hand);
  limb([0.05, -0.19, 0.06], [0.26, -0.46, 0.42], 0.052, sleeve, hand);
  // where the fist sits relative to the bolt knob when holding it, and over the open action
  const KNOB_HOLD = new THREE.Vector3(0.016, -0.03, 0.02);
  const PORT = new THREE.Vector3(0.03, BORE_Y - 0.035, -0.2);
  const _knob = new THREE.Vector3(), _hand = new THREE.Vector3();
  rifle.traverse((o) => { if (o.isMesh) o.castShadow = false; });

  // muzzle flash + ejected casings
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: 0xffffff }));
  flash.scale.setScalar(0.22);
  flash.position.set(0, BORE_Y, -1.09);
  flash.visible = false;
  rifle.add(flash);
  const caseGeo = lathe([[0.0062, 0], [0.0062, 0.045], [0.0042, 0.052], [0.0042, 0.062], [0, 0.062]], 10);
  const casings = [];

  // poses
  const HIP = { p: new THREE.Vector3(0.24, -0.12, -0.36), r: new THREE.Euler(0.02, 0.02, 0.06) };
  const ADS = { p: new THREE.Vector3(0, 0, -0.035), r: new THREE.Euler(0, 0, 0) };
  const state = { ads: 0, recoil: 0, recoilV: 0, bolt: -1, reload: -1, swayX: 0, swayY: 0, time: 0, ejected: false, boltTime: 1.05 };
  const tmpE = new THREE.Euler();

  function fire() {
    state.recoilV = 9;
    flash.visible = true;
    flash.material.rotation = Math.random() * Math.PI;
    flash.scale.setScalar(0.18 + Math.random() * 0.1);
    flashLight.intensity = 6;
  }

  function eject() {
    const m = new THREE.Mesh(caseGeo, brass);
    rifle.localToWorld(m.position.set(0.02, BORE_Y + 0.01, -0.2));
    camera.worldToLocal(m.position);
    m.rotation.set(Math.random(), Math.random(), Math.random());
    camera.add(m);
    casings.push({ m, v: new THREE.Vector3(0.9 + Math.random() * 0.3, 1.1 + Math.random() * 0.4, 0.4), w: new THREE.Vector3(8, 14, 3), t: 0 });
  }

  /**
   * @param look {x, y} look angular velocity (rad/s) for lag sway
   * @returns events fired this frame: 'boltUp' | 'boltBack' | 'boltForward' | 'boltDown' | 'reloadDone'
   */
  function update(dt, { ads, look }) {
    const ev = [];
    state.time += dt;
    state.ads += (ads - state.ads) * (1 - Math.exp(-dt * 14));
    // spring recoil
    state.recoilV += (-state.recoil * 160 - state.recoilV * 16) * dt;
    state.recoil += state.recoilV * dt;
    state.swayX += (THREE.MathUtils.clamp(-look.x * 0.012, -0.03, 0.03) - state.swayX) * (1 - Math.exp(-dt * 8));
    state.swayY += (THREE.MathUtils.clamp(look.y * 0.012, -0.03, 0.03) - state.swayY) * (1 - Math.exp(-dt * 8));
    if (flash.visible && (flashLight.intensity *= Math.exp(-dt * 40)) < 0.4) flash.visible = false;

    // bolt cycle: lift, pull, eject, push, lower
    let boltRot = 0, boltSlide = 0, roll = 0, dip = 0;
    if (state.bolt >= 0) {
      const t = (state.bolt += dt / state.boltTime);
      const marks = [['boltUp', 0.08], ['boltBack', 0.34], ['boltForward', 0.6], ['boltDown', 0.82]];
      for (const [name, at] of marks) if (t >= at && t - dt / state.boltTime < at) ev.push(name);
      boltRot = ss(0.05, 0.2, t) * (1 - ss(0.72, 0.88, t)) * 1.45;
      boltSlide = ss(0.22, 0.42, t) * (1 - ss(0.5, 0.68, t)) * 0.085;
      if (t >= 0.42 && !state.ejected) { eject(); state.ejected = true; }
      roll = Math.sin(Math.PI * Math.min(1, t)) * 0.16;
      dip = Math.sin(Math.PI * Math.min(1, t)) * 0.012;
      if (t >= 1) { state.bolt = -1; state.ejected = false; }
    }
    if (state.reload >= 0) {
      const t = (state.reload += dt / 2.6);
      const k = ss(0, 0.15, t) * (1 - ss(0.85, 1, t));
      roll += k * 0.55; dip += k * 0.05;
      boltRot = Math.max(boltRot, k * 1.45);
      boltSlide = Math.max(boltSlide, ss(0.12, 0.22, t) * (1 - ss(0.78, 0.86, t)) * 0.085);
      for (let i = 0; i < 5; i++) { const at = 0.3 + i * 0.1; if (t >= at && t - dt / 2.6 < at) ev.push('roundIn'); }
      if (t >= 1) { state.reload = -1; ev.push('reloadDone'); }
    }
    bolt.rotation.z = boltRot;
    bolt.position.z = -0.11 + boltSlide;

    // right hand: reach for the knob, ride it through the cycle (or push rounds in), back to the grip
    let grab = 0, port = 0, press = 0;
    if (state.bolt >= 0) grab = ss(0, 0.07, state.bolt) * (1 - ss(0.86, 1, state.bolt));
    if (state.reload >= 0) {
      const t = state.reload;
      grab = ss(0, 0.06, t) * (1 - ss(0.9, 1, t));
      port = ss(0.2, 0.28, t) * (1 - ss(0.74, 0.8, t));
      for (let i = 0; i < 5; i++) press = Math.max(press, Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.26 - i * 0.1) / 0.08))));
    }
    bolt.updateMatrix();
    _knob.copy(knob.position).applyMatrix4(bolt.matrix).add(KNOB_HOLD);
    _hand.copy(PORT).y += 0.012 * (1 - press);
    _knob.lerp(_hand, port);
    hand.position.lerpVectors(GRIP, _knob, grab);
    hand.rotation.set(grab * (0.25 - 0.15 * port), grab * 0.2, grab * (boltRot * 0.3 - 0.3));
    const c = ss(0.2, 0.8, grab);
    for (const f of curl) { f.m.scale.set(1, 1 - 0.7 * c, 1); f.m.position.copy(f.p).multiplyScalar(1 - 0.55 * c); }

    const a = ss(0, 1, state.ads);
    const breathe = Math.sin(state.time * 1.4) * 0.002;
    rifle.position.lerpVectors(HIP.p, ADS.p, a);
    rifle.position.x += state.swayX * (1 - a * 0.8);
    rifle.position.y += state.swayY * (1 - a * 0.8) + breathe * (1 - a) - dip;
    rifle.position.z += state.recoil * 0.06;
    tmpE.set(
      HIP.r.x * (1 - a) + state.recoil * 0.12 + state.swayY * 0.6,
      HIP.r.y * (1 - a) + state.swayX * 0.8,
      HIP.r.z * (1 - a) + roll,
    );
    rifle.rotation.copy(tmpE);

    for (let i = casings.length - 1; i >= 0; i--) {
      const c = casings[i];
      c.t += dt;
      c.v.y -= 9.8 * dt;
      c.m.position.addScaledVector(c.v, dt);
      c.m.rotation.x += c.w.x * dt; c.m.rotation.y += c.w.y * dt;
      if (c.t > 1.2) { camera.remove(c.m); casings.splice(i, 1); }
    }
    return ev;
  }

  return {
    scene, camera, rifle, state, poses: { HIP, ADS },
    fire,
    reset() {
      Object.assign(state, { ads: 0, recoil: 0, recoilV: 0, bolt: -1, reload: -1, swayX: 0, swayY: 0, time: 0, ejected: false });
      for (const c of casings) camera.remove(c.m);
      casings.length = 0;
    },
    cycleBolt() { state.bolt = 0; state.ejected = false; },
    setBoltTime(sec) { state.boltTime = sec; },
    reload() { state.reload = 0; },
    get busy() { return state.bolt >= 0 || state.reload >= 0; },
    update,
    resize(aspect) { camera.aspect = aspect; camera.updateProjectionMatrix(); },
  };
}
