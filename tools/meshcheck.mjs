import { buildWolfGeometry } from '../src/wolf/WolfModel.js';
for (const r of [0.008, 0.006]) {
  const g = buildWolfGeometry(r);
  const geo = g.geometry;
  const w = geo.attributes.skinWeight.array;
  let bad = 0; for (let i = 0; i < w.length; i += 4) { const s = w[i]+w[i+1]+w[i+2]+w[i+3]; if (Math.abs(s-1) > 1e-3) bad++; }
  const fur = geo.attributes.furLen.array; let fmax = 0, fmin = 1; for (const f of fur) { fmax = Math.max(fmax, f); fmin = Math.min(fmin, f); }
  geo.computeBoundingBox();
  console.log(r, g.stats, 'badWeights', bad, 'fur', fmin.toFixed(4), fmax.toFixed(4), 'bbox', geo.boundingBox.min.toArray().map(v=>v.toFixed(3)), geo.boundingBox.max.toArray().map(v=>v.toFixed(3)));
}
