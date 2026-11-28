// Базовый браузерный аудит: логин, рабочий экран, консоль, прокрутка.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:5123';
const OUT = '../docs/screenshots';
fs.mkdirSync(OUT, { recursive: true });

const consoleMessages = [];
const pageErrors = [];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await context.newPage();

page.on('console', (m) => {
  consoleMessages.push({ type: m.type(), text: m.text(), location: m.location() });
});
page.on('pageerror', (e) => pageErrors.push({ message: e.message, stack: e.stack }));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
console.log('URL after boot:', page.url());
console.log('TITLE:', await page.title());
await page.screenshot({ path: `${OUT}/login-1366.png` });

// Логин студента.
const cards = await page.locator('.role-card').count();
console.log('role cards:', cards);
const inputs = await page.locator('.login input').evaluateAll((els) => els.map((e) => ({ id: e.id, type: e.type, placeholder: e.placeholder })));
console.log('login inputs:', JSON.stringify(inputs));

await page.locator('#login-joinCode').fill('DEMO123');
await page.locator('#login-fullName').fill('Иванов Иван');
await page.screenshot({ path: `${OUT}/login-filled-1366.png` });
await page.locator('.login button.btn--primary').click();

await page.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(3000);
console.log('URL after login:', page.url());

const info = await page.evaluate(() => {
  const app = document.querySelector('#app');
  const panes = [...document.querySelectorAll('.pane')].map((p) => ({
    cls: p.className,
    rect: { w: Math.round(p.getBoundingClientRect().width), h: Math.round(p.getBoundingClientRect().height) },
    title: p.querySelector('.pane__title')?.textContent ?? null,
  }));
  const buttons = [...document.querySelectorAll('.editor-toolbar button')].map((b) => ({
    text: (b.textContent || '').trim(),
    title: b.getAttribute('title'),
    disabled: b.disabled,
  }));
  const docW = document.documentElement.scrollWidth;
  const docH = document.documentElement.scrollHeight;
  const vizEmpty = document.querySelector('.viz-empty__text')?.textContent ?? null;
  const counter = document.querySelector('.player__counter')?.textContent ?? null;
  const line = document.querySelector('.player__line')?.textContent ?? null;
  return {
    panes,
    buttons,
    docW,
    docH,
    innerW: window.innerWidth,
    innerH: window.innerHeight,
    hScroll: docW > window.innerWidth,
    vizEmpty,
    counter,
    line,
    tabs: [...document.querySelectorAll('.tab')].map((t) => t.textContent.trim()),
    topbarText: document.querySelector('.topbar__title')?.textContent ?? null,
    problemTitle: document.querySelector('.problem__title')?.textContent ?? null,
  };
});
console.log('WORKSPACE INFO:', JSON.stringify(info, null, 2));

await page.screenshot({ path: `${OUT}/student-1366.png` });

// Проверка отклика кнопок: Run.
async function clickToolbar(label) {
  const btn = page.locator('.editor-toolbar button', { hasText: label });
  await btn.first().click();
  await page.waitForTimeout(300);
}
await clickToolbar('Запустить');
await page.waitForTimeout(3500);
const consoleTab = await page.locator('.pane--bottom .pane__body').innerText().catch(() => '');
console.log('RUN RESULT TEXT:', consoleTab.slice(0, 500));
await page.screenshot({ path: `${OUT}/student-run-1366.png` });

console.log('CONSOLE MESSAGES:', JSON.stringify(consoleMessages, null, 2));
console.log('PAGE ERRORS:', JSON.stringify(pageErrors, null, 2));

await browser.close();
