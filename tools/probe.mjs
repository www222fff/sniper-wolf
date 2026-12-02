import puppeteer from 'puppeteer-core';
const [query, code] = [process.argv[2], process.argv[3]];
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:5173/wolf.html?manual&capture&${query}`);
await page.waitForFunction('window.__ready === true', { timeout: 60000 });
console.log(JSON.stringify(await page.evaluate(code), null, 0));
await browser.close();
