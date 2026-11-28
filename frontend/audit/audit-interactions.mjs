// Интерактивный аудит: все кнопки, ресайз, полный экран, консоль, разрешения.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:5123';
const OUT = '../docs/screenshots';
fs.mkdirSync(OUT, { recursive: true });

const consoleMsgs = [];
const pageErrors = [];
const problems = [];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await context.newPage();
page.on('console', (m) => consoleMsgs.push({ type: m.type(), text: m.text() }));
page.on('pageerror', (e) => pageErrors.push({ message: e.message, stack: (e.stack || '').split('\n').slice(0, 5).join('\n') }));

const log = (...a) => console.log(...a);

async function dismissOnboarding() {
  const skip = page.locator('.onboard-tip__close');
  if (await skip.count()) {
    await skip.click().catch(() => {});
    await page.waitForTimeout(400);
  }
}

async function measure(tag) {
  const m = await page.evaluate(() => {
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
    };
    const visible = (sel) => [...document.querySelectorAll(sel)].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const toolbar = document.querySelector('.editor-toolbar');
    return {
      inner: { w: window.innerWidth, h: window.innerHeight },
      doc: { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight },
      body: { sw: document.body.scrollWidth, sh: document.body.scrollHeight },
      hScroll: document.documentElement.scrollWidth > window.innerWidth + 1,
      panes: visible('.pane').map((p) => ({ cls: p.className, r: rect(p) })),
      toolbarOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth + 1 : null,
      toolbar: toolbar ? { w: toolbar.clientWidth, sw: toolbar.scrollWidth } : null,
      topbarOverflow: (() => {
        const t = document.querySelector('.topbar');
        return t ? { w: t.clientWidth, sw: t.scrollWidth } : null;
      })(),
    };
  });
  log(`MEASURE[${tag}]`, JSON.stringify(m));
  return m;
}

await page.goto(BASE + '/#/login');
await page.waitForTimeout(1000);
await page.screenshot({ path: `${OUT}/login.png` });
log('LOGIN URL', page.url());

await page.locator('#login-joinCode').fill('DEMO123');
await page.locator('#login-fullName').fill('Иванов Иван');
await page.locator('.login button.btn--primary').click();
await page.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2800);
await dismissOnboarding();
await page.waitForTimeout(500);
log('WORKSPACE URL', page.url());

// 1366
await measure('1366x768');
await page.screenshot({ path: `${OUT}/student-1366.png` });

// 1920
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(900);
await measure('1920x1080');
await page.screenshot({ path: `${OUT}/student-1920.png` });

// 2560
await page.setViewportSize({ width: 2560, height: 1440 });
await page.waitForTimeout(900);
await measure('2560x1440');
await page.screenshot({ path: `${OUT}/student-2560.png` });

// назад на 1366
await page.setViewportSize({ width: 1366, height: 768 });
await page.waitForTimeout(900);

// Resize: тянем вертикальный разделитель.
const beforeW = await page.evaluate(() => {
  const p = document.querySelector('.pane--problem');
  return Math.round(p.getBoundingClientRect().width);
});
const rz = await page.locator('.resizer--v').first().boundingBox();
if (rz) {
  await page.mouse.move(rz.x + rz.width / 2, rz.y + rz.height / 2);
  await page.mouse.down();
  await page.mouse.move(rz.x + rz.width / 2 + 80, rz.y + rz.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}
const afterW = await page.evaluate(() => {
  const p = document.querySelector('.pane--problem');
  return Math.round(p.getBoundingClientRect().width);
});
log('RESIZE problem pane', beforeW, '->', afterW);

// Полный экран.
const fsBtn = page.locator('.editor-toolbar button[title="Полноэкранный режим редактора"]');
await fsBtn.click();
await page.waitForTimeout(700);
const fsState = await page.evaluate(() => {
  const p = document.querySelector('.pane--editor');
  const r = p.getBoundingClientRect();
  return { cls: p.className, w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left) };
});
log('FULLSCREEN', JSON.stringify(fsState));
await page.screenshot({ path: `${OUT}/student-fullscreen.png` });
await fsBtn.click();
await page.waitForTimeout(700);
const fsState2 = await page.evaluate(() => {
  const p = document.querySelector('.pane--editor');
  const r = p.getBoundingClientRect();
  return { cls: p.className, w: Math.round(r.width), h: Math.round(r.height) };
});
log('FULLSCREEN EXIT', JSON.stringify(fsState2));

// Кнопка Запустить.
await page.locator('.editor-toolbar button', { hasText: 'Запустить' }).first().click();
await page.waitForTimeout(3500);
const runTab = await page.locator('.bottom-tabs .tab--active').innerText().catch(() => '');
const runBody = await page.locator('.pane--bottom .pane__body').innerText().catch(() => '');
log('RUN active tab:', runTab, '| body:', runBody.slice(0, 300).replace(/\n/g, ' / '));
await page.screenshot({ path: `${OUT}/student-run-result.png` });

// Визуализация (стартовый код = return -1).
await page.locator('.editor-toolbar button', { hasText: 'Визуализация' }).first().click();
await page.waitForTimeout(3500);
const traceBody = await page.locator('.pane--bottom .pane__body').innerText().catch(() => '');
log('TRACE body:', traceBody.slice(0, 400).replace(/\n/g, ' / '));
const vizInfo = await page.evaluate(() => {
  const host = document.querySelector('.viz-host');
  return {
    html: host ? host.innerHTML.slice(0, 400) : null,
    empty: document.querySelector('.viz-empty__text')?.textContent ?? null,
    counter: document.querySelector('.player__counter')?.textContent ?? null,
    line: document.querySelector('.player__line')?.textContent ?? null,
    cells: document.querySelectorAll('.viz-cell, .viz-bar').length,
    svg: document.querySelectorAll('.viz-host svg').length,
  };
});
log('VIZ INFO', JSON.stringify(vizInfo));
await page.screenshot({ path: `${OUT}/student-trace-wrong.png` });

// Кнопки плеера.
const playerState = async (tag) => {
  const s = await page.evaluate(() => ({
    counter: document.querySelector('.player__counter')?.textContent ?? null,
    line: document.querySelector('.player__line')?.textContent ?? null,
    desc: document.querySelector('.pane--bottom .pane__body')?.innerText?.slice(0, 200) ?? null,
  }));
  log(`PLAYER[${tag}]`, JSON.stringify(s));
};
await playerState('initial');
const stepFwd = page.locator('.player__btn[title="Шаг вперёд"]');
await stepFwd.click();
await page.waitForTimeout(300);
await playerState('step+1');
await page.locator('.player__btn[title="В конец"]').click();
await page.waitForTimeout(300);
await playerState('end');
await page.locator('.player__btn[title="В начало"]').click();
await page.waitForTimeout(300);
await playerState('start');
await page.locator('.player__btn[title="Воспроизвести"]').click();
await page.waitForTimeout(1200);
await page.locator('.player__btn[title="Пауза"]').click().catch(() => {});
await playerState('after-play');
// Скорость
await page.locator('.player__speed').selectOption('4');
await page.waitForTimeout(200);

// Проверить.
await page.locator('.editor-toolbar button', { hasText: 'Проверить' }).first().click();
await page.waitForTimeout(5000);
const testsBody = await page.locator('.pane--bottom .pane__body').innerText().catch(() => '');
log('CHECK body:', testsBody.slice(0, 500).replace(/\n/g, ' / '));
await page.screenshot({ path: `${OUT}/student-tests.png` });

// Ввод: открыть модалку, изменить данные.
await page.locator('.editor-toolbar button', { hasText: 'Ввод' }).first().click();
await page.waitForTimeout(600);
const modalTitle = await page.locator('.modal__title').innerText().catch(() => 'no modal');
log('INPUT MODAL:', modalTitle);
await page.screenshot({ path: `${OUT}/student-input-modal.png` });
const textarea = page.locator('.modal textarea');
const currentVal = await textarea.inputValue().catch(() => '');
log('INPUT VALUE:', currentVal);
await textarea.fill('[[9,8,7,6,5],5]');
await page.locator('.modal__footer button', { hasText: 'Применить' }).click();
await page.waitForTimeout(800);
log('TOAST after apply:', await page.locator('.toast__text').allInnerTexts().catch(() => []));

// Случайный массив.
await page.locator('.editor-toolbar button', { hasText: 'Массив' }).first().click();
await page.waitForTimeout(800);
log('TOAST random:', await page.locator('.toast__text').allInnerTexts().catch(() => []));

// Сброс.
await page.locator('.editor-toolbar button', { hasText: 'Сброс' }).first().click();
await page.waitForTimeout(500);
const confirmTitle = await page.locator('.modal__title').innerText().catch(() => 'no modal');
log('RESET MODAL:', confirmTitle);
await page.locator('.modal__footer button', { hasText: 'Сбросить' }).click();
await page.waitForTimeout(600);
log('TOAST reset:', await page.locator('.toast__text').allInnerTexts().catch(() => []));

// Следующая задача.
await page.locator('.editor-toolbar button', { hasText: 'Следующая' }).first().click();
await page.waitForTimeout(2500);
await dismissOnboarding();
log('NEXT PROBLEM URL:', page.url(), '| title:', await page.locator('.topbar__title-text').innerText().catch(() => ''));
await page.screenshot({ path: `${OUT}/student-next-problem.png` });

// Список задач в топбаре.
await page.locator('.topbar__actions button', { hasText: 'Задачи' }).first().click();
await page.waitForTimeout(600);
log('PROBLEM LIST MODAL:', await page.locator('.modal__title').innerText().catch(() => 'no modal'), '| items:', await page.locator('.submission-item').count());
await page.screenshot({ path: `${OUT}/student-problem-list.png` });
await page.locator('.modal__close').click();
await page.waitForTimeout(500);

// Тема.
await page.locator('[data-theme-toggle]').click();
await page.waitForTimeout(500);
log('THEME:', await page.evaluate(() => document.documentElement.getAttribute('data-theme')));
await page.screenshot({ path: `${OUT}/student-dark.png` });
await page.locator('[data-theme-toggle]').click();
await page.waitForTimeout(400);

log('CONSOLE MESSAGES:', JSON.stringify(consoleMsgs, null, 2));
log('PAGE ERRORS:', JSON.stringify(pageErrors, null, 2));

await browser.close();
