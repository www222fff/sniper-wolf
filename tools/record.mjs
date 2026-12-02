// Records deterministic gameplay clips frame by frame (manual clock), 30 fps, to mp4.
// usage: node tools/record.mjs '<json steps>' [outDir=~/Movies/sniper-wolf/raw] [WxH=1920x1080]
//   step: { eval } | { advance: s } | { wait: ms } | { rec: "name", seconds, each: "js run every frame" }
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const steps = JSON.parse(process.argv[2]);
const out = process.argv[3] || `${os.homedir()}/Movies/sniper-wolf/raw`;
const [W, H] = (process.argv[4] || '1920x1080').split('x').map(Number);
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('http://localhost:5173/index.html?manual&capture', { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 90000 });
await page.evaluate(() => document.body.classList.remove('capture'));

for (const s of steps) {
  if (s.eval) { const r = await page.evaluate(`(() => { const g = window.__game; return (${s.eval}); })()`); if (r !== undefined && r !== 1) console.log("eval", JSON.stringify(r)); }
  if (s.advance) await page.evaluate((sec) => window.__game.advance(sec), s.advance);
  if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
  if (s.rec) {
    const dir = fs.mkdtempSync(`${os.tmpdir()}/rec-`);
    const n = Math.round(s.seconds * 30);
    for (let i = 0; i < n; i++) {
      await page.evaluate((each) => {
        const g = window.__game;
        if (each) new Function('g', each)(g);
        g.frame(); g.frame();
      }, s.each || '');
      await page.screenshot({ path: `${dir}/${String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92 });
    }
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', `${dir}/%05d.jpg`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'medium', `${out}/${s.rec}.mp4`]);
    fs.rmSync(dir, { recursive: true });
    console.log(`clip ${s.rec} ${s.seconds}s`);
  }
}
if (errs.length) console.log('ERRORS', errs.slice(0, 5));
await browser.close();
