import * as THREE from 'three';

/**
 * Tileable 3D Worley texture: R = distance to the nearest strand centre (0 at the
 * centre), G = that strand's relative length, B = its tint. Sampled in bind-pose
 * space so every shell agrees on where a strand is.
 */
export function createStrandTexture(size = 64, cells = 16, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = cells * cells * cells;
  const fp = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    fp[i * 5] = rnd(); fp[i * 5 + 1] = rnd(); fp[i * 5 + 2] = rnd();
    fp[i * 5 + 3] = rnd(); fp[i * 5 + 4] = rnd();
  }
  const data = new Uint8Array(size * size * size * 4);
  const tpc = size / cells;
  const wrap = (v) => ((v % cells) + cells) % cells;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const px = (x + 0.5) / tpc, py = (y + 0.5) / tpc, pz = (z + 0.5) / tpc;
        const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
        let best = 9, bl = 0, bt = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const ix = cx + dx, iy = cy + dy, iz = cz + dz;
              const id = wrap(ix) + cells * (wrap(iy) + cells * wrap(iz));
              const fx = ix + fp[id * 5], fy = iy + fp[id * 5 + 1], fz = iz + fp[id * 5 + 2];
              const d = Math.hypot(px - fx, py - fy, pz - fz);
              if (d < best) { best = d; bl = fp[id * 5 + 3]; bt = fp[id * 5 + 4]; }
            }
          }
        }
        const o = (x + size * (y + size * z)) * 4;
        data[o] = Math.min(255, (best / 0.85) * 255);
        data[o + 1] = bl * 255;
        data[o + 2] = bt * 255;
        data[o + 3] = 255;
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** Uniforms shared by every fur layer of every wolf. */
export function createFurUniforms() {
  return {
    uStrand: { value: createStrandTexture() },
    uStrandScale: { value: 1 / 0.05 },
    uFurScale: { value: 1 },
    uRimColor: { value: new THREE.Color(0.55, 0.62, 0.8) },
    uRimStrength: { value: 0.55 },
    uMouthColor: { value: new THREE.Color(0.16, 0.035, 0.04) },
  };
}

/**
 * h = 0 is the skin layer (opaque, double-sided so the open mouth shows flesh);
 * h in (0, 1] are fur shells.
 */
export function createFurMaterial(h, shared) {
  const isShell = h > 0;
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: isShell ? 0.82 : 0.9,
    metalness: 0,
    sheen: isShell ? 0.5 : 0.15,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0.75, 0.75, 0.8),
    side: isShell ? THREE.FrontSide : THREE.DoubleSide,
    alphaToCoverage: isShell,
  });
  const uH = { value: h };
  m.userData.uH = uH;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uH });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float furLen;
        attribute vec3 comb;
        attribute float tipDark;
        uniform float uH;
        uniform float uFurScale;
        varying vec3 vBindPos;
        varying float vFurLen;
        varying float vTipDark;`)
      .replace('#include <begin_vertex>', `
        float fl = furLen * uFurScale;
        vec3 transformed = position + normal * (fl * uH) + comb * (fl * uH * uH * 0.75);
        vBindPos = position;
        vFurLen = fl;
        vTipDark = tipDark;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler3D;
        uniform float uH;
        uniform sampler3D uStrand;
        uniform float uStrandScale;
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform vec3 uMouthColor;
        varying vec3 vBindPos;
        varying float vFurLen;
        varying float vTipDark;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uH > 0.0) {
          if (vFurLen < 0.0012) discard;
          vec4 st = texture(uStrand, vBindPos * uStrandScale * mix(2.2, 1.0, smoothstep(0.004, 0.025, vFurLen)));
          float hl = uH / (0.55 + 0.45 * st.g);
          if (hl > 1.0) discard;
          float rad = mix(0.92, 0.1, pow(hl, 0.8));
          float cov = 1.0 - smoothstep(rad - 0.14, rad + 0.04, st.r);
          // shells seen edge-on smear strand slices into streaks: thin the outer layers there
          float ndv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
          cov *= mix(1.0, mix(0.25, 1.0, smoothstep(0.04, 0.32, ndv)), smoothstep(0.2, 0.6, hl));
          if (cov < 0.04) discard;
          diffuseColor.a = cov;
          diffuseColor.rgb *= mix(0.8, 1.2, st.b);
          diffuseColor.rgb *= mix(0.5, 1.0, pow(uH, 0.6));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35, vTipDark * smoothstep(0.62, 0.95, hl));
        } else {
          diffuseColor.rgb *= mix(1.0, 0.4, smoothstep(0.001, 0.006, vFurLen));
          if (!gl_FrontFacing) diffuseColor.rgb = uMouthColor;
        }`)
      .replace('#include <opaque_fragment>', `
        float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        outgoingLight += uRimColor * rimF * uRimStrength * diffuseColor.rgb * (uH > 0.0 ? (0.4 + 0.9 * uH) : 0.3);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (isShell ? 'wolf-fur-shell' : 'wolf-fur-skin');
  return m;
}
