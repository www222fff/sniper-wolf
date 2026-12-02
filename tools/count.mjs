import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 800 });
await p.goto('http://localhost:5173/index.html?manual&capture'); await p.waitForFunction('window.__ready === true', { timeout: 90000 });
console.log(await p.evaluate(() => { const g = window.__game; g.start(); for (let i = 0; i < 8; i++) g.place(i, 60 + i * 25, (i % 2 ? 1 : -1) * 0.08 * i, 'approach'); g.frame(); g.frame();
  const scene = g.scene; const c = {}; let shadow = 0;
  scene.traverseVisible((o) => { if (!o.isMesh && !o.isPoints && !o.isLine) return; let top = o; while (top.parent && top.parent !== scene) top = top.parent; const k = (top.name || top.type) + ':' + (o.isInstancedMesh ? 'inst' : 'm'); c[k] = (c[k] || 0) + 1; if (o.castShadow) shadow++; });
  const w = g.pack.agents[0].wolf.object; const names = {}; w.traverseVisible((o) => { if (o.isMesh) { const k = o.name || o.geometry.type; names[k] = (names[k] || 0) + 1; } }); return JSON.stringify({ c, shadow, names, ...g.stats() }); }));
await b.close();
