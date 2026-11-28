// Браузерная проверка панели преподавателя: разделы, действия, защита решения,
// CSV, консоль и скриншоты для docs/screenshots.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:5123';
const OUT = '../docs/screenshots';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

const check = (name, ok, extra = '') => {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  locale: 'ru-RU',
  acceptDownloads: true,
});
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('requestfailed', (r) => {
  if (!r.url().includes('/api/')) failedRequests.push(`${r.method()} ${r.url()} — ${r.failure()?.errorText ?? ''}`);
});

async function settle(ms = 500) {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => document.querySelectorAll('.toast--visible').length === 0, { timeout: 9000 }).catch(() => {});
}
async function openTab(id) {
  await page.locator(`.teacher-tab[data-tab="${id}"]`).click();
  await page.waitForTimeout(1100);
}
async function confirmDanger() {
  await page.locator('.modal__footer .btn--danger').click();
  await page.waitForTimeout(400);
}
const tabButton = (id) => page.locator(`.teacher-tab[data-tab="${id}"]`);
const apiGet = (path) => page.evaluate(async (p) => {
  const res = await fetch(p, { headers: { Accept: 'application/json' } });
  return { status: res.status, data: await res.json().catch(() => null) };
}, path);

// ================= Вход =================
await page.goto(BASE + '/#/login');
await page.waitForTimeout(700);
await page.locator('.role-card', { hasText: 'Преподаватель' }).click();
await page.locator('#login-username').fill('teacher');
await page.locator('#login-password').fill('teacher123');
await page.locator('.login button.btn--primary').click();
await page.waitForURL(/\/teacher/, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2600);
check('вход преподавателя', /\/teacher/.test(page.url()), page.url());
check('вкладки панели отрисованы', (await page.locator('.teacher-tab').count()) === 5, String(await page.locator('.teacher-tab').count()));

// ================= Мониторинг =================
await page.locator('.teacher-monitor-table').waitFor({ timeout: 15000 });
const stats = await page.locator('.stat-hero__value').allInnerTexts();
check('мониторинг: 4 метрики', stats.length === 4, stats.join(' / '));
const rows = await page.locator('.teacher-monitor-table tbody tr').count();
check('мониторинг: строки студентов', rows >= 5, String(rows));

const headerInfo = await page.evaluate(() => {
  const heads = [...document.querySelectorAll('.teacher-col-head')];
  const clipped = heads
    .filter((th) => {
      const text = th.querySelector('.teacher-col-head__text');
      return !th.title || !text || text.scrollWidth > text.clientWidth + 1 || th.scrollHeight > th.clientHeight + 1;
    })
    .map((th) => th.title);
  const wrap = document.querySelector('.teacher-table-wrap');
  return {
    count: heads.length,
    withTitles: heads.filter((th) => (th.title || '').length > 0).length,
    clipped,
    wrapScrollable: wrap ? wrap.scrollWidth > wrap.clientWidth + 1 : false,
    pageHScroll: document.documentElement.scrollWidth > window.innerWidth + 1,
  };
});
check('мониторинг: заголовки задач не обрезаны и с тултипами',
  headerInfo.count === 15 && headerInfo.withTitles === headerInfo.count && headerInfo.clipped.length === 0,
  JSON.stringify(headerInfo));
check('мониторинг: нет горизонтальной прокрутки страницы (1920)', !headerInfo.pageHScroll);
await page.screenshot({ path: `${OUT}/teacher-monitoring.png` });

// 1366: заголовки должны переноситься, а прокрутка — внутри таблицы.
await page.setViewportSize({ width: 1366, height: 768 });
await page.waitForTimeout(900);
const narrow = await page.evaluate(() => {
  const heads = [...document.querySelectorAll('.teacher-col-head')];
  const clipped = heads.filter((th) => {
    const text = th.querySelector('.teacher-col-head__text');
    return !text || text.scrollWidth > text.clientWidth + 1 || th.scrollHeight > th.clientHeight + 1;
  }).length;
  const wrap = document.querySelector('.teacher-table-wrap');
  return {
    clipped,
    wrapScrollable: wrap ? wrap.scrollWidth > wrap.clientWidth + 1 : false,
    pageHScroll: document.documentElement.scrollWidth > window.innerWidth + 1,
  };
});
check('мониторинг 1366: заголовки не обрезаны', narrow.clipped === 0, JSON.stringify(narrow));
check('мониторинг 1366: горизонтальный скролл внутри таблицы, страница не прокручивается',
  narrow.wrapScrollable && !narrow.pageHScroll, JSON.stringify(narrow));
await page.screenshot({ path: `${OUT}/teacher-monitoring-1366.png` });
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(700);

// CSV-выгрузка.
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 20000 }),
  page.locator('[data-testid="monitor-export"]').click(),
]);
const downloadPath = await download.path();
const csv = downloadPath ? fs.readFileSync(downloadPath, 'utf8') : '';
const csvLines = csv.trim().split(/\r?\n/);
check('CSV: файл скачан', /\.csv$/i.test(download.suggestedFilename()), download.suggestedFilename());
check('CSV: есть шапка и строки студентов', csvLines[0].replace(/^\uFEFF/, '').startsWith('Студент;') && csvLines.length >= 6, `строк: ${csvLines.length}`);
check('CSV: разделитель ; и итоговый столбец', csvLines[0].includes(';Решено') && csvLines[1].split(';').length >= 4, csvLines[0].slice(0, 80));

// Переключатель рейтинга.
const ratingSwitch = page.locator('.teacher-toolbar .switch');
const ratingInput = ratingSwitch.locator('input');
const ratingBefore = await ratingInput.isChecked();
await ratingSwitch.click();
await page.waitForTimeout(900);
const ratingOff = await ratingInput.isChecked();
check('мониторинг: переключатель рейтинга выключается', ratingBefore && !ratingOff);
await ratingSwitch.click();
await page.waitForTimeout(900);
check('мониторинг: переключатель рейтинга включается обратно', await ratingInput.isChecked());
const ratingState = await apiGet('/api/teacher/dashboard');
check('мониторинг: рейтинг сохранён на сервере', ratingState.data?.ratingEnabled !== false, JSON.stringify(ratingState.data?.ratingEnabled));

// Обновление и пустая ячейка.
const updatedBefore = await page.locator('.teacher-updated').innerText();
await page.waitForTimeout(1100);
await page.locator('[data-testid="monitor-refresh"]').click();
await page.waitForTimeout(1400);
const updatedAfter = await page.locator('.teacher-updated').innerText();
check('мониторинг: кнопка «Обновить» обновляет данные', /Обновлено/.test(updatedAfter) && updatedAfter !== updatedBefore, `${updatedBefore} → ${updatedAfter}`);
const emptyRow = page.locator('.teacher-monitor-table tbody tr', { hasText: 'Козлов Дмитрий' });
await emptyRow.locator('td.teacher-cell').first().locator('button').click();
await page.waitForTimeout(700);
const emptyToast = await page.locator('.toast__text').allInnerTexts();
check('мониторинг: клик по пустой ячейке объясняет отсутствие попытки', emptyToast.some((t) => /нет попыток/.test(t)), emptyToast.join(' | '));
await page.waitForTimeout(4200);

// ================= Попытка и защита решения =================
const studentRow = page.locator('.teacher-monitor-table tbody tr', { hasText: 'Иванов Иван' });
await studentRow.locator('td.teacher-cell').nth(5).locator('button').click();
await page.locator('.modal .teacher-code__line').first().waitFor({ timeout: 15000 });
check('попытка: модалка открыта', /Попытка/.test(await page.locator('.modal__title').innerText()));
const codeLines = await page.locator('.modal .teacher-code__line').count();
check('попытка: код решения загружен', codeLines > 10, `строк кода: ${codeLines}`);
const reportSummary = (await page.locator('.teacher-attempt__report-summary').innerText()).replace(/\n/g, ' ');
check('попытка: результаты проверки', /Пройдено \d+ из \d+/.test(reportSummary), reportSummary);

await page.locator('[data-testid="defense-input"]').fill('[[1,3,5,7,9],7]');
await page.locator('[data-testid="visualize-run"]').click();
await page.locator('[data-testid="trace-player"]').waitFor({ timeout: 30000 });
const traceInitial = await page.evaluate(() => ({
  counter: document.querySelector('.teacher-trace__counter')?.textContent ?? '',
  cells: [...document.querySelectorAll('.teacher-array__cell')].map((c) => c.textContent),
  activeLine: document.querySelectorAll('.teacher-code__line--active').length,
  description: document.querySelector('[data-testid="trace-description"]')?.textContent ?? '',
}));
check('защита: плеер трассы построен', /Шаг\s*1\s*\/\s*\d+/.test(traceInitial.counter), traceInitial.counter);
check('защита: значения массива показаны', traceInitial.cells.join(',') === '1,3,5,7,9', traceInitial.cells.join(','));
check('защита: подсветка строки кода', traceInitial.activeLine === 1, String(traceInitial.activeLine));
check('защита: описание текущего события', traceInitial.description.length > 10, traceInitial.description.replace(/\n/g, ' ').slice(0, 100));

// Шагаем до события чтения/сравнения, чтобы подсветить ячейку массива.
let highlighted = 0;
for (let i = 0; i < 25; i++) {
  highlighted = await page.locator('.teacher-array__cell--read, .teacher-array__cell--compare, .teacher-array__cell--write').count();
  if (highlighted > 0) break;
  await page.locator('.teacher-trace__controls .player__btn[title="Шаг вперёд"]').click();
  await page.waitForTimeout(120);
}
check('защита: роль элемента массива подсвечена', highlighted > 0, String(highlighted));

// Воспроизведение.
const counterBeforePlay = await page.locator('.teacher-trace__counter').innerText();
await page.locator('.teacher-trace__controls .player__btn--primary').click();
await page.waitForTimeout(1300);
const counterAfterPlay = await page.locator('.teacher-trace__counter').innerText();
check('защита: воспроизведение работает', counterAfterPlay !== counterBeforePlay, `${counterBeforePlay} → ${counterAfterPlay}`);
await page.locator('.teacher-trace__controls .player__btn--primary').click();
await page.waitForTimeout(200);

await page.locator('.modal__body').evaluate((el) => el.scrollTop = el.scrollHeight);
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/teacher-defense.png` });

// Устная защита.
const oralInput = page.locator('[data-testid="oral-defense-toggle"]');
await page.locator('.teacher-defense-switch').click();
await page.waitForTimeout(1200);
check('защита: отметка «требует устной защиты» ставится', await oralInput.isChecked());
await page.locator('.teacher-defense-switch').click();
await page.waitForTimeout(1200);
check('защита: отметка «требует устной защиты» снимается', !(await oralInput.isChecked()));

// Ручная оценка.
const reviewInputs = page.locator('.teacher-review input');
await reviewInputs.nth(0).fill('10');
await reviewInputs.nth(1).fill('20');
await page.locator('[data-testid="review-save"]').click();
await page.waitForTimeout(1500);
const reviewToast = await page.locator('.toast__text').allInnerTexts();
check('попытка: ручная оценка сохраняется', reviewToast.some((t) => /Оценка сохранена/.test(t)), reviewToast.join(' | '));
await page.locator('.modal__close').click();
await page.waitForTimeout(600);

// ================= Задания =================
await openTab('problems');
await page.locator('#problem-filter').waitFor({ timeout: 10000 });
await page.locator('#problem-filter').selectOption('active');
await page.waitForTimeout(500);
const activeRows = await page.locator('[data-testid="problem-row"]').count();
check('задания: список активных заданий', activeRows >= 15, String(activeRows));
await page.screenshot({ path: `${OUT}/teacher-problems.png` });

// Динамические поля редактора: добавление/удаление без сохранения.
await page.locator('[data-testid="problem-create"]').click();
await page.waitForTimeout(500);
const paramsInitial = await page.locator('[data-param-row]').count();
await page.locator('[data-testid="param-add"]').click();
await page.locator('[data-testid="param-add"]').click();
const paramsAfter = await page.locator('[data-param-row]').count();
const hintsInitial = await page.locator('[data-hint-row]').count();
await page.locator('[data-testid="hint-add"]').click();
const hintsAfter = await page.locator('[data-hint-row]').count();
const testsInitial = await page.locator('[data-test-row]').count();
await page.locator('[data-testid="test-add"]').click();
const testsAfter = await page.locator('[data-test-row]').count();
await page.locator('[data-testid="test-remove"]').last().click();
const testsRemoved = await page.locator('[data-test-row]').count();
check('задания: редактор добавляет/удаляет параметры, подсказки и тесты',
  paramsAfter === paramsInitial + 2 && hintsAfter === hintsInitial + 1 && testsAfter === testsInitial + 1 && testsRemoved === testsInitial,
  `params ${paramsInitial}→${paramsAfter}, hints ${hintsInitial}→${hintsAfter}, tests ${testsInitial}→${testsAfter}→${testsRemoved}`);
await page.locator('.modal__footer .btn--ghost').click();
await page.waitForTimeout(700);

const stamp = Date.now().toString(36);
const problemSlug = `teacher-check-${stamp}`;
await page.locator('[data-testid="problem-create"]').click();
await page.waitForTimeout(600);
await page.locator('#problem-slug').fill(problemSlug);
await page.locator('#problem-title').fill('Проверка редактора заданий');
await page.locator('.modal__footer .btn--primary').click();
await page.waitForTimeout(2400);
const problemRow = page.locator(`[data-testid="problem-row"][data-slug="${problemSlug}"]`);
check('задания: создание через UI', (await problemRow.count()) === 1, problemSlug);

await problemRow.locator('button', { hasText: 'Изменить' }).click();
await page.waitForTimeout(800);
await page.locator('#problem-title').fill('Проверка редактора заданий (изменено)');
await page.locator('.modal__footer .btn--primary').click();
await page.waitForTimeout(2400);
check('задания: редактирование через UI', (await problemRow.innerText()).includes('(изменено)'),
  (await problemRow.innerText()).replace(/\n/g, ' | ').slice(0, 120));

await page.locator('#problem-search').fill(problemSlug);
await page.waitForTimeout(500);
check('задания: поиск фильтрует список', (await page.locator('[data-testid="problem-row"]').count()) === 1);
await page.locator('#problem-search').fill('');
await page.waitForTimeout(400);
// Для архивации показываем все задания, иначе строка скроется фильтром «активные».
await page.locator('#problem-filter').selectOption('all');
await page.waitForTimeout(500);

await problemRow.locator('[data-testid="problem-archive"]').click();
await page.waitForTimeout(500);
await confirmDanger();
await page.waitForTimeout(2200);
check('задания: архивация', (await problemRow.innerText()).includes('В архиве'));
await problemRow.locator('[data-testid="problem-restore"]').click();
await page.waitForTimeout(2200);
check('задания: восстановление из архива', !(await problemRow.innerText()).includes('В архиве'));
// Возвращаем в архив, чтобы не мешать студентам.
await problemRow.locator('[data-testid="problem-archive"]').click();
await page.waitForTimeout(500);
await confirmDanger();
await page.waitForTimeout(1800);

// ================= Группы =================
await openTab('groups');
const groupName = `Группа проверки ${stamp}`;
await page.locator('[data-testid="group-create"]').click();
await page.waitForTimeout(500);
await page.locator('#group-name').fill(groupName);
await page.locator('.modal__footer .btn--primary').click();
await page.waitForTimeout(2400);
const groupRow = page.locator('[data-testid="group-row"]', { hasText: groupName });
check('группы: создание', (await groupRow.count()) === 1, groupName);
const codeBefore = (await groupRow.locator('.teacher-join-code__value').innerText()).trim();
check('группы: код входа сгенерирован', /^[A-Z0-9]{6}$/.test(codeBefore), codeBefore);
await settle(200);
await page.screenshot({ path: `${OUT}/teacher-groups.png` });

await groupRow.locator('[data-testid="group-rotate"]').click();
await page.waitForTimeout(500);
await confirmDanger();
await page.waitForTimeout(2200);
const codeAfter = (await groupRow.locator('.teacher-join-code__value').innerText()).trim();
check('группы: смена кода входа', codeAfter !== codeBefore && /^[A-Z0-9]{6}$/.test(codeAfter), `${codeBefore} → ${codeAfter}`);

// Копирование кода существующей группы.
const demoRow = page.locator('[data-testid="group-row"]', { hasText: 'Демонстрационная группа' });
await demoRow.locator('[data-testid="group-copy"]').click();
await page.waitForTimeout(800);
const copyToast = await page.locator('.toast__text').allInnerTexts();
check('группы: копирование кода входа', copyToast.some((t) => /Код группы скопирован/.test(t)), copyToast.join(' | '));
await page.waitForTimeout(4200);

// ================= Занятия =================
await openTab('sessions');
await page.locator('[data-testid="session-create"]').click();
await page.waitForTimeout(1000);
const counterInitial = await page.locator('.teacher-picker__counter').innerText();
await page.locator('.teacher-picker__head button', { hasText: 'Выбрать все' }).click();
const counterAll = await page.locator('.teacher-picker__counter').innerText();
await page.locator('.teacher-picker__head button', { hasText: 'Снять все' }).click();
const counterNone = await page.locator('.teacher-picker__counter').innerText();
check('занятия: массовый выбор и снятие задач',
  /Выбрано: 0/.test(counterInitial) &&
    /Выбрано: (\d+) · обязательных: \1 · дополнительных: 0/.test(counterAll) &&
    /Выбрано: 0/.test(counterNone),
  `${counterInitial.trim()} → ${counterAll.trim()} → ${counterNone.trim()}`);
await page.locator('.modal__footer .btn--ghost').click();
await page.waitForTimeout(700);

const sessionTitle = `Занятие проверки ${stamp}`;
await page.locator('[data-testid="session-create"]').click();
await page.waitForTimeout(1000);
const groupOption = await page.locator('#session-group option', { hasText: groupName }).getAttribute('value');
check('занятия: новая группа доступна в списке', !!groupOption, String(groupOption));
await page.locator('#session-group').selectOption(groupOption);
await page.locator('#session-title').fill(sessionTitle);
for (const id of [1, 2]) {
  await page.locator(`[data-problem-id="${id}"] [data-testid="session-problem-include"]`).check();
}
await page.locator('[data-problem-id="2"] [data-testid="session-problem-mandatory"]').uncheck();
const pickerCounter = await page.locator('.teacher-picker__counter').innerText();
check('занятия: выбор обязательных и дополнительных задач',
  /Выбрано: 2/.test(pickerCounter) && /обязательных: 1/.test(pickerCounter) && /дополнительных: 1/.test(pickerCounter),
  pickerCounter);
await page.locator('.modal__footer .btn--primary').click();
await page.waitForTimeout(3000);
const sessionCard = page.locator('[data-testid="session-card"]', { hasText: sessionTitle });
check('занятия: создание с задачами', (await sessionCard.count()) === 1, sessionTitle);
const sessionText = (await sessionCard.innerText()).replace(/\n/g, ' | ');
check('занятия: состав задач в карточке',
  /Всего задач: 2/.test(sessionText) && /Обязательных: 1/.test(sessionText) && /Дополнительных: 1/.test(sessionText),
  sessionText.slice(0, 180));
await settle(200);
await page.screenshot({ path: `${OUT}/teacher-sessions.png` });

await sessionCard.locator('[data-testid="session-edit"]').click();
await page.waitForTimeout(1100);
const includedInEdit = await page.locator('.teacher-picker__item--included').count();
check('занятия: редактирование подгружает состав', includedInEdit === 2, String(includedInEdit));
await page.locator('#session-title').fill(`${sessionTitle} (изменено)`);
await page.locator('.modal__footer .btn--primary').click();
await page.waitForTimeout(3000);
const editedCard = page.locator('[data-testid="session-card"]', { hasText: `${sessionTitle} (изменено)` });
check('занятия: редактирование сохраняется', (await editedCard.count()) === 1);

await editedCard.locator('[data-testid="session-end"]').click();
await page.waitForTimeout(500);
await confirmDanger();
await page.waitForTimeout(2400);
check('занятия: досрочное завершение', (await editedCard.innerText()).includes('Завершено'));

// ================= Активность =================
await openTab('activity');
await page.waitForTimeout(1200);
const attemptsCount = await page.locator('[data-testid="activity-attempt"]').count();
const savesCount = await page.locator('[data-testid="activity-save"]').count();
check('активность: последние попытки', attemptsCount > 0, String(attemptsCount));
check('активность: последние сохранения', savesCount > 0, String(savesCount));
await settle(200);
await page.screenshot({ path: `${OUT}/teacher-activity.png` });

await page.locator('[data-testid="activity-save"]').first().click();
await page.locator('.modal .teacher-code__line').first().waitFor({ timeout: 15000 });
check('активность: сохранённый код открывается', (await page.locator('.modal .teacher-code__line').count()) > 3);
await page.locator('.modal__close').click();
await page.waitForTimeout(600);

await page.locator('[data-testid="activity-attempt"]').first().click();
await page.locator('.modal .teacher-code__line').first().waitFor({ timeout: 15000 });
check('активность: попытка открывается из ленты', /Попытка/.test(await page.locator('.modal__title').innerText()));
await page.locator('.modal__close').click();
await page.waitForTimeout(500);

// ================= Итоги =================
const pageText = await page.locator('body').innerText();
check('интерфейс: нет мусорных значений', !/undefined|NaN|\[object Object\]/.test(pageText), pageText.slice(0, 60));
check('консоль: 0 ошибок', consoleErrors.length === 0, JSON.stringify(consoleErrors));
check('pageerror: 0 ошибок', pageErrors.length === 0, JSON.stringify(pageErrors));
check('сетевые запросы к API: без ошибок', failedRequests.length === 0, JSON.stringify(failedRequests));

const failed = results.filter((r) => !r.ok);
console.log(`\nИТОГ: ${results.length - failed.length}/${results.length} проверок пройдено`);
if (failed.length) console.log('ПРОВАЛЕНЫ:', JSON.stringify(failed, null, 2));
if (consoleErrors.length) console.log('CONSOLE ERRORS:', JSON.stringify(consoleErrors, null, 2));
if (pageErrors.length) console.log('PAGE ERRORS:', JSON.stringify(pageErrors, null, 2));

fs.writeFileSync(
  'audit/teacher-results.json',
  JSON.stringify({ base: BASE, results, consoleErrors, pageErrors, failedRequests }, null, 2),
);
await browser.close();
if (failed.length) process.exitCode = 1;
