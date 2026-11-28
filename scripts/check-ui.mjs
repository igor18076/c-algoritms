// Минимальная браузерная проверка контейнера: SPA рендерится, консоль чистая.
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://127.0.0.1:8080';
const out = process.argv[3] || '../docs/screenshots/container-login.png';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
await page.screenshot({ path: out });
const content = await page.content();
const hasApp = content.includes('AlgoLab');
const bodyLen = (await page.locator('body').innerText()).length;

console.log(JSON.stringify({
  url: base,
  title: await page.title(),
  hasAlgoLabMarkup: hasApp,
  visibleTextLength: bodyLen,
  consoleErrors: errors,
}, null, 2));

await browser.close();
