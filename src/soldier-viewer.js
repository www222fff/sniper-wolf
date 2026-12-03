// Dev viewer for the soldier model/animator. `window.__viewer` drives it headlessly:
// set(stance, speed), play(action), die(side), advance(sec), view(dx, y, dz), render().
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSoldier } from './soldier/SoldierModel.js';
import { SoldierAnimator } from './soldier/SoldierAnimator.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9aa6b4);
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 200);
camera.position.set(2.6, 1.4, -2.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.95, 0);
scene.add(new THREE.HemisphereLight(0xdfe8f5, 0x8a8f96, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 6, -4);
sun.castShadow = true;
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const soldier = createSoldier();
scene.add(soldier.object);
const anim = new SoldierAnimator(soldier);
const manual = new URLSearchParams(location.search).has('manual');
let circle = false;

function step(dt) {
  if (circle) anim.turnRate = anim.speed / 6;
  anim.update(dt);
}
function render() { controls.update(); renderer.render(scene, camera); }

window.__viewer = {
  soldier, anim, camera, controls, render, THREE,
  set(stance, speed = 0, turn = false) { anim.stance = stance; anim.targetSpeed = speed; anim.speed = speed; circle = turn; },
  play(a) { anim.play(a); },
  die(s) { anim.die(s); },
  advance(sec) { const n = Math.ceil(sec * 60); for (let i = 0; i < n; i++) step(sec / n); },
  view(dx, y, dz, ty = 0.95) {
    const p = soldier.object.position;
    controls.target.set(p.x, ty, p.z);
    camera.position.set(p.x + dx, y, p.z + dz);
    render();
  },
};
window.__ready = true;
let last = performance.now();
renderer.setAnimationLoop(() => {
  if (manual) return;
  const now = performance.now();
  step(Math.min(0.05, (now - last) / 1000));
  last = now;
  render();
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
