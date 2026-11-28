// Финальная браузерная проверка: кнопки, разрешения, консоль, скриншоты, преподаватель.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:5123';
const OUT = '../docs/screenshots';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
const pageErrors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => pageErrors.push(e.message));

const check = (name, ok, extra = '') => {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

const api = (path, body) => page.evaluate(async ({ path, body }) => {
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
}, { path, body });

const measureOverflow = () => page.evaluate(() => {
  const toolbar = document.querySelector('.editor-toolbar');
  const topbar = document.querySelector('.topbar');
  const paneEditor = document.querySelector('.pane--editor');
  const actionBtns = [...document.querySelectorAll('.action-btn')].map((b) => b.getBoundingClientRect());
  let overlaps = 0;
  for (let i = 0; i < actionBtns.length; i++) {
    for (let j = i + 1; j < actionBtns.length; j++) {
      const a = actionBtns[i], b = actionBtns[j];
      if (a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1) overlaps++;
    }
  }
  return {
    innerW: window.innerWidth,
    docScrollW: document.documentElement.scrollWidth,
    bodyScrollW: document.body.scrollWidth,
    hScroll: document.documentElement.scrollWidth > window.innerWidth + 1,
    toolbarOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth + 1 : null,
    topbarOverflow: topbar ? topbar.scrollWidth > topbar.clientWidth + 1 : null,
    paneEditorOverflow: paneEditor ? paneEditor.scrollWidth > paneEditor.clientWidth + 1 : null,
    actionOverlaps: overlaps,
  };
});

// ================= СТУДЕНТ =================
await page.goto(BASE + '/#/login');
await page.waitForTimeout(1000);
await page.screenshot({ path: `${OUT}/login.png` });
const loginForm = await page.evaluate(() => ({
  roleCards: document.querySelectorAll('.role-card').length,
  inputs: [...document.querySelectorAll('.login input')].map((i) => i.id),
  submit: document.querySelector('.login .btn--primary')?.textContent,
  lang: document.documentElement.lang,
}));
check('login: экран входа отрисован', loginForm.roleCards === 2 && loginForm.inputs.length === 2, JSON.stringify(loginForm));
check('login: язык документа ru', loginForm.lang === 'ru');

await page.locator('#login-joinCode').fill('DEMO123');
await page.locator('#login-fullName').fill('Иванов Иван');
await page.locator('.login button.btn--primary').click();
await page.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2800);
check('login: студент вошёл', /\/student/.test(page.url()), page.url());

// Onboarding: видим, но не блокирует кнопки.
const onboardVisible = await page.locator('.onboard-tip').isVisible().catch(() => false);
if (onboardVisible) {
  await page.screenshot({ path: `${OUT}/onboarding.png` });
  const tipBox = await page.locator('.onboard-tip').boundingBox();
  const runBox = await page.locator('.action-btn', { hasText: 'Запустить' }).boundingBox();
  const tipOverToolbar = tipBox && runBox ? !(tipBox.y + tipBox.height < runBox.y || tipBox.y > runBox.y + runBox.height) : false;
  check('onboarding: показан новичку', true);
  check('onboarding: не перекрывает кнопку «Запустить»', !tipOverToolbar);
  await page.locator('.action-btn', { hasText: 'Запустить' }).click();
  await page.waitForTimeout(3000);
  const consoleActive = await page.locator('.tab--active').innerText().catch(() => '');
  check('onboarding: клики по кнопкам не блокируются', /Консоль/.test(consoleActive), consoleActive);
  await page.locator('.onboard-tip__close').click().catch(() => {});
  await page.waitForTimeout(400);
}
check('onboarding: закрывается', !(await page.locator('.onboard-tip').isVisible().catch(() => false)));

// Кнопки панели действий.
const buttons = await page.evaluate(() => ({
  actions: [...document.querySelectorAll('.action-btn')].map((b) => ({ label: b.querySelector('.action-btn__label')?.textContent, hint: b.querySelector('.action-btn__hint')?.textContent, title: b.title })),
  subbar: [...document.querySelectorAll('.editor-subbar button')].map((b) => ({ text: b.textContent.trim(), title: b.title, disabled: b.disabled })),
  saveChip: document.querySelector('.save-chip')?.textContent?.trim(),
}));
check('кнопки: три главных действия с пояснениями', buttons.actions.length === 3 && buttons.actions.every((b) => b.label && b.hint && b.title), JSON.stringify(buttons.actions));
check('кнопки: подпанель данных содержит все действия', buttons.subbar.length >= 6, JSON.stringify(buttons.subbar));

// Автосохранение.
await page.locator('.monaco-editor .view-lines').click();
await page.keyboard.press('Control+End');
await page.keyboard.type('\n// autosave-ui-check');
await page.waitForTimeout(350);
const pendingText = await page.locator('.save-chip').innerText();
await page.waitForTimeout(2500);
const savedText = await page.locator('.save-chip').innerText();
check('автосохранение: есть индикатор и состояния', /изменения/i.test(pendingText) && /Сохранено/.test(savedText), `${pendingText.replace(/\n/g, ' ')} → ${savedText.replace(/\n/g, ' ')}`);

// Ввод данных.
const beforeInput = await page.locator('.input-preview').innerText();
await page.locator('.editor-subbar button', { hasText: 'Данные' }).click();
await page.waitForTimeout(500);
await page.locator('.modal textarea').fill('[[9,2,7,4],2]');
await page.locator('.modal__footer button', { hasText: 'Применить' }).click();
await page.waitForTimeout(700);
const afterInput = await page.locator('.input-preview').innerText();
check('кнопка «Данные»: модалка и применение', beforeInput !== afterInput && afterInput.includes('9,2,7,4'), `${beforeInput} → ${afterInput}`);
await page.screenshot({ path: `${OUT}/student-input.png` });

// Случайный массив.
await page.locator('.editor-subbar button[title^="Сгенерировать"]').click();
await page.waitForTimeout(700);
const afterRandom = await page.locator('.input-preview').innerText();
check('кнопка «Случайный массив»: данные меняются', afterRandom !== afterInput, afterRandom);

// Сброс.
await page.locator('.editor-subbar button', { hasText: 'Сброс' }).click();
await page.waitForTimeout(500);
const confirmVisible = await page.locator('.modal__title', { hasText: 'Сброс кода' }).isVisible().catch(() => false);
await page.locator('.modal__footer button', { hasText: 'Сбросить' }).click();
await page.waitForTimeout(800);
const resetToast = (await page.locator('.toast__text').allInnerTexts()).some((t) => /Код сброшен/.test(t));
check('кнопка «Сброс»: подтверждение и сброс', confirmVisible && resetToast);

// Справка.
await page.locator('.editor-subbar button[title^="Как работать"]').click();
await page.waitForTimeout(500);
const helpVisible = await page.locator('.modal__title', { hasText: 'Как работать' }).isVisible().catch(() => false);
await page.locator('.modal__close').click();
check('кнопка «?»: справка открывается', helpVisible);

// Следующая задача.
const titleBefore = await page.locator('.topbar__title-text').innerText();
await page.locator('.editor-subbar button', { hasText: 'Далее' }).click();
await page.waitForTimeout(2600);
const titleAfter = await page.locator('.topbar__title-text').innerText();
check('кнопка «Далее»: переход к следующей задаче', titleBefore !== titleAfter, `${titleBefore} → ${titleAfter}`);

// Последняя задача — кнопка недоступна.
await page.evaluate(() => { window.location.hash = '#/student/heap-sort'; });
await page.waitForTimeout(2400);
const nextDisabled = await page.locator('.editor-subbar button', { hasText: 'Далее' }).isDisabled();
const nextTitle = await page.locator('.editor-subbar button', { hasText: 'Далее' }).getAttribute('title');
check('последняя задача: «Далее» недоступна с объяснением', nextDisabled && /последняя/i.test(nextTitle || ''), nextTitle || '');

// Ресайз панелей.
const widthsBefore = await page.evaluate(() => ['.pane--problem', '.pane--editor', '.pane--viz'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().width)));
const r1 = await page.locator('.resizer--v').first().boundingBox();
if (r1) {
  await page.mouse.move(r1.x + 2, r1.y + r1.height / 2);
  await page.mouse.down();
  await page.mouse.move(r1.x + 2 + 70, r1.y + r1.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}
const widthsAfter = await page.evaluate(() => ['.pane--problem', '.pane--editor', '.pane--viz'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().width)));
check('разделители: панели меняют размер', widthsAfter[0] > widthsBefore[0] + 30, `${widthsBefore.join('/')} → ${widthsAfter.join('/')}`);

// Полный экран.
await page.locator('.editor-toolbar button[title^="Полноэкранный"]').click();
await page.waitForTimeout(600);
const fsRect = await page.evaluate(() => {
  const el = document.querySelector('.pane--editor');
  const r = el.getBoundingClientRect();
  return { fixed: el.className.includes('editor-pane--fullscreen'), w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
});
check('полный экран: редактор занимает окно', fsRect.fixed && fsRect.w === 1366 && fsRect.h === 768, JSON.stringify(fsRect));
await page.screenshot({ path: `${OUT}/student-fullscreen.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
const fsOut = await page.evaluate(() => !document.querySelector('.pane--editor').className.includes('editor-pane--fullscreen'));
check('полный экран: Esc выходит', fsOut);

// Визуализация + бинарный поиск с указателями.
await api('/api/problems/binary-search/save', { code: `public static int BinarySearch(int[] array, int target)
{
    int low = 0;
    int high = array.Length - 1;
    int result = -1;
    while (low <= high)
    {
        int mid = low + (high - low) / 2;
        if (array[mid] == target)
        {
            result = mid;
            high = mid - 1;
        }
        else if (array[mid] < target)
        {
            low = mid + 1;
        }
        else
        {
            high = mid - 1;
        }
    }
    return result;
}` });
await page.evaluate(() => { window.location.hash = '#/student/binary-search'; });
await page.waitForTimeout(2500);
const runBtn = page.locator('.action-btn', { hasText: 'Запустить' });
await runBtn.click();
await page.waitForTimeout(2500);
check('кнопка «Запустить»: работает', /Консоль/.test(await page.locator('.tab--active').innerText()));

await page.locator('.action-btn', { hasText: 'Визуализация' }).click();
await page.waitForTimeout(5000);
const vizCheck = await page.evaluate(() => ({
  cells: document.querySelectorAll('.viz-cell').length,
  pointers: document.querySelectorAll('.viz-pointer').length,
  frames: document.querySelector('.player__counter')?.textContent,
  desc: document.querySelector('.player__desc')?.textContent,
  treeHidden: document.querySelectorAll('.viz-tab')[1]?.hidden,
}));
check('кнопка «Визуализация»: строится по трассе (ячейки)', vizCheck.cells === 5 && vizCheck.frames && vizCheck.frames !== '0 / 0', JSON.stringify(vizCheck));

// Найти кадр с mid.
let foundMid = false;
for (let i = 0; i < 20 && !foundMid; i++) {
  await page.locator('.player__btn[title^="Шаг вперёд"]').click();
  await page.waitForTimeout(120);
  foundMid = await page.locator('.viz-pointer', { hasText: 'mid' }).count() > 0;
}
const pointerNames = await page.locator('.viz-pointer').allInnerTexts();
const roleCount = await page.locator('.viz-cell[data-role="compare"]').count();
check('бинарный поиск: указатели left/mid/right', foundMid && pointerNames.includes('left') && pointerNames.includes('right'), pointerNames.join(','));
await page.screenshot({ path: `${OUT}/viz-binary-pointers.png` });

// Проверка по тестам.
const checkBtn = page.locator('.action-btn', { hasText: 'Проверить' });
await checkBtn.click();
await page.waitForTimeout(300);
const busyDuringCheck = await runBtn.isDisabled();
await page.waitForTimeout(12000);
const testsText = await page.locator('.pane--bottom').innerText();
check('проверка: кнопки блокируются на время выполнения', busyDuringCheck);
check('кнопка «Проверить»: результаты тестов', /Пройдено \d+ из \d+ тестов/.test(testsText), testsText.split('\n').slice(0, 5).join(' / '));
await page.screenshot({ path: `${OUT}/student-tests.png` });

// Статистика и попытки.
await page.locator('.tab', { hasText: 'Статистика' }).click();
await page.waitForTimeout(700);
const statsTabText = await page.locator('.pane--bottom').innerText();
check('вкладка «Статистика»: не пустая', /Сравнения/.test(statsTabText), statsTabText.replace(/\n/g, ' / ').slice(0, 120));
await page.locator('.tab', { hasText: 'Попытки' }).click();
await page.waitForTimeout(2200);
const subsText = await page.locator('.pane--bottom').innerText();
check('вкладка «Попытки»: загружает историю', /Принято|Неверный|из \d+ тестов/.test(subsText), subsText.replace(/\n/g, ' / ').slice(0, 160));

// Ошибка компиляции.
await api('/api/problems/find-min/save', { code: `public static int FindMin(int[] array)
{
    int min = array[0];
    for (int i = 1; i < array.Length; i++)
    {
        if (array[i] = min)
        {
            min = array[i];
        }
    }
    return min;
}` });
await page.evaluate(() => { window.location.hash = '#/student/find-min'; });
await page.waitForTimeout(2400);
await page.locator('.action-btn', { hasText: 'Проверить' }).click();
await page.waitForTimeout(9000);
const diagText = await page.locator('.pane--bottom').innerText();
const diagActive = await page.locator('.tab--active').innerText();
check('ошибка компиляции: понятное объяснение', /Несовпадение типов|Ошибка компиляции/.test(diagText) && /Диагностика/.test(diagActive), diagText.replace(/\n/g, ' / ').slice(0, 180));
await page.screenshot({ path: `${OUT}/error-compilation.png` });

// Отрицательные/нули/дубликаты в столбцах (разворот массива).
await api('/api/problems/reverse-array/save', { code: `public static void ReverseArray(int[] array)
{
    int i = 0;
    int j = array.Length - 1;
    while (i < j)
    {
        int t = array[i];
        array[i] = array[j];
        array[j] = t;
        i++;
        j--;
    }
}` });
await page.evaluate(() => { window.location.hash = '#/student/reverse-array'; });
await page.waitForTimeout(2400);
await page.locator('.editor-subbar button', { hasText: 'Данные' }).click();
await page.waitForTimeout(500);
await page.locator('.modal textarea').fill('[[0,-5,3,100,-2]]');
await page.locator('.modal__footer button', { hasText: 'Применить' }).click();
await page.waitForTimeout(700);
await page.locator('.action-btn', { hasText: 'Визуализация' }).click();
await page.waitForTimeout(4500);
const barsInfo = await page.evaluate(() => ({
  bars: document.querySelectorAll('.viz-bar').length,
  values: [...document.querySelectorAll('.viz-bar__value')].map((v) => v.textContent),
  zeroLine: document.querySelectorAll('.viz-zero').length,
}));
check('визуализация: отрицательные и нули в столбцах', barsInfo.bars === 5 && barsInfo.zeroLine === 1, JSON.stringify(barsInfo));
await page.screenshot({ path: `${OUT}/viz-negative-bars.png` });

// Тема.
await page.locator('[data-theme-toggle]').click();
await page.waitForTimeout(500);
const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
check('переключатель темы', theme === 'dark', String(theme));
await page.screenshot({ path: `${OUT}/student-dark.png` });
await page.locator('[data-theme-toggle]').click();
await page.waitForTimeout(400);

// Скриншоты workspace на трёх разрешениях + проверка прокрутки.
await page.evaluate(() => { window.location.hash = '#/student'; });
await page.waitForTimeout(2600);
const dims = [[1366, 768], [1920, 1080], [2560, 1440]];
for (const [w, h] of dims) {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(900);
  const m = await measureOverflow();
  check(`разрешение ${w}×${h}: нет горизонтальной прокрутки`, !m.hScroll && !m.toolbarOverflow && m.actionOverlaps === 0, JSON.stringify(m));
  await page.screenshot({ path: `${OUT}/student-${w}.png` });
}
await page.setViewportSize({ width: 1366, height: 768 });
await page.waitForTimeout(700);

// Текст интерфейса.
const uiText = await page.locator('body').innerText();
check('interface: нет мусорных значений', !/undefined|NaN|\[object Object\]|�/.test(uiText), uiText.slice(0, 80));

// ================= ПРЕПОДАВАТЕЛЬ =================
await page.locator('.topbar__actions button[title="Выйти"]').click();
await page.waitForTimeout(1500);
await page.locator('.role-card', { hasText: 'Преподаватель' }).click();
await page.waitForTimeout(400);
await page.locator('#login-username').fill('teacher');
await page.locator('#login-password').fill('teacher123');
await page.locator('.login button.btn--primary').click();
await page.waitForURL(/\/teacher/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2500);
check('login: преподаватель вошёл', /\/teacher/.test(page.url()), page.url());
const teacherInfo = await page.evaluate(() => ({
  hasTable: !!document.querySelector('.data-table'),
  stats: [...document.querySelectorAll('.stat-hero__value')].map((e) => e.textContent),
  title: document.title,
}));
check('панель преподавателя: дашборд отрисован', teacherInfo.hasTable, JSON.stringify(teacherInfo));
await page.screenshot({ path: `${OUT}/teacher-panel.png` });
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/teacher-panel-1920.png` });
const teacherOverflow = await measureOverflow();
check('панель преподавателя 1920: без горизонтальной прокрутки', !teacherOverflow.hScroll, JSON.stringify(teacherOverflow));

console.log('\nCONSOLE ERRORS:', JSON.stringify(consoleErrors));
console.log('PAGE ERRORS:', JSON.stringify(pageErrors));
const failed = results.filter((r) => !r.ok);
console.log(`\nИТОГ: ${results.length - failed.length}/${results.length} проверок пройдено`);
if (failed.length) console.log('ПРОВАЛЕНЫ:', JSON.stringify(failed, null, 2));
fs.writeFileSync('audit/final-results.json', JSON.stringify({ results, consoleErrors, pageErrors }, null, 2));
await browser.close();
