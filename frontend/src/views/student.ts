// Главный экран студента: условие + редактор + визуализация + результаты.
import { api } from '../api/api';
import {
  CELL_STATUS_COLOR,
  CELL_STATUS_LABEL,
  EXECUTION_STATUS_LABEL,
  type ProblemListItem,
  type ProblemView,
  type TestReport,
  type ExecutionResult,
  type CompileDiagnostic,
} from '../api/types';
import { makeResizable } from '../core/resize';
import { navigate, setViewCleanup } from '../core/router';
import { setSession } from '../core/session';
import { syncThemeButtons } from '../core/theme';
import { toast, toastFromError } from '../core/toast';
import { buildTopbar } from '../core/topbar';
import { confirmModal, openModal } from '../core/modal';
import { startOnboarding } from '../core/onboarding';
import {
  debounce,
  el,
  formatJson,
  formatNumber,
  formatTime,
  validateInputJson,
} from '../core/utils';
import { EditorPanel } from '../student/editorPanel';
import { defaultInputJson, extractInitialArray, randomArrayInput } from '../student/input';
import { renderProblemPanel } from '../student/problem';
import { renderTraceTab, ResultsPanel } from '../student/resultsPanel';
import { buildTraceModel, type Frame } from '../student/viz/traceModel';
import { Player } from '../student/viz/player';

interface VizConfig {
  mode: 'bars' | 'cells';
  arrayParam: string;
}

export async function renderStudent(root: HTMLElement, params: Record<string, string>): Promise<void> {
  // Проверка сессии.
  let me;
  try {
    me = await api.me();
  } catch {
    toast('Не удалось получить данные сессии.', 'error');
    navigate('/login');
    return;
  }
  if (!me.role) {
    navigate('/login');
    return;
  }
  setSession(me);

  let problems: ProblemListItem[] = [];
  try {
    problems = await api.problems();
  } catch (err) {
    toastFromError(err);
  }

  // Выбираем текущую задачу.
  let slug = params.slug;
  if (!slug && problems.length) {
    // Первая нерешённая, иначе первая.
    const firstUnsolved = problems.find((p) => p.status !== 'Solved');
    slug = (firstUnsolved ?? problems[0]).slug;
  }
  if (!slug) {
    root.appendChild(el('div', { className: 'state' }, [
      el('div', { className: 'state__icon', text: '📭' }),
      el('div', { className: 'state__title', text: 'Нет задач' }),
      el('div', { className: 'state__text', text: 'Пока не добавлено ни одной задачи.' }),
    ]));
    return;
  }

  // Загружаем условие задачи.
  let problem: ProblemView;
  try {
    problem = await api.problem(slug);
  } catch (err) {
    toastFromError(err);
    root.appendChild(el('div', { className: 'state' }, [
      el('div', { className: 'state__icon', text: '⚠️' }),
      el('div', { className: 'state__title', text: 'Не удалось загрузить задачу' }),
    ]));
    return;
  }

  const viz: VizConfig = parseVizConfig(problem);
  const initialCode = problem.lastCode ?? problem.starterCode;
  let inputJson = defaultInputJson(problem);

  // ---------- Каркас ----------
  const app = el('div', { className: 'app', style: 'display:flex;flex-direction:column;height:100vh;' });
  const topbar = buildTopbar({
    title: `${problem.title}`,
    subtitle: problem.levelDisplay || problem.level,
    onHome: () => navigate('/student'),
  });
  app.appendChild(topbar.bar);

  const workspace = el('div', { className: 'workspace' });
  const main = el('div', { className: 'workspace__main' });
  const hResizer = el('div', { className: 'resizer resizer--h' });
  const bottomWrap = el('div', { className: 'workspace__bottom' });
  workspace.appendChild(main);
  workspace.appendChild(hResizer);
  workspace.appendChild(bottomWrap);
  app.appendChild(workspace);
  root.appendChild(app);

  // Три колонки.
  const problemPane = el('div', { className: 'pane pane--problem' });
  const editorPane = el('div', { className: 'pane pane--editor' });
  const vizPane = el('div', { className: 'pane pane--viz' });

  const resizer1 = el('div', { className: 'resizer resizer--v' });
  const resizer2 = el('div', { className: 'resizer resizer--v' });

  main.append(problemPane, resizer1, editorPane, resizer2, vizPane);

  // Заголовок задачи.
  const pHeader = el('div', { className: 'pane__header' });
  pHeader.appendChild(el('span', { className: 'pane__title', text: 'Условие задачи' }));
  problemPane.appendChild(pHeader);
  const pBody = el('div');
  problemPane.appendChild(pBody);
  renderProblemPanel(pBody, problem);

  // Редактор.
  const editorPanel = new EditorPanel(editorPane, initialCode, {
    onRun: () => void runCode(),
    onCheck: () => void checkSolution(),
    onTrace: () => void traceCode(),
    onEditInput: () => void editInput(),
    onRandomArray: () => void randomArray(),
    onResetCode: () => void resetCode(),
    onNextProblem: () => void nextProblem(),
  }, onCodeChange);
  editorPanel.setTheme(document.documentElement.getAttribute('data-theme') === 'dark');

  // Визуализация.
  const vizHeader = el('div', { className: 'pane__header' });
  vizHeader.appendChild(el('span', { className: 'pane__title', text: 'Визуализация' }));
  const modeBadge = el('span', { className: 'badge', text: viz.mode === 'bars' ? 'Столбцы' : 'Ячейки' });
  vizHeader.appendChild(modeBadge);
  vizPane.appendChild(vizHeader);

  const vizHost = el('div', { className: 'viz-host' });
  vizPane.appendChild(vizHost);

  const playerHost = el('div');
  vizPane.appendChild(playerHost);

  // Результаты.
  const resultsPanel = new ResultsPanel(bottomWrap);

  // ---------- Плеер визуализации ----------
  const player = new Player({
    host: playerHost,
    renderHost: vizHost,
    mode: viz.mode,
    onFrame: (frame: Frame | null) => {
      editorPanel.highlightLine(frame?.line ?? null);
      resultsPanel.setContent('trace', renderTraceTab(frame));
    },
    onPlayingChange: () => {
      /* не требуется */
    },
  });

  // ---------- Перетаскивание разделителей ----------
  makeResizable(resizer1, problemPane, editorPane, 'horizontal');
  makeResizable(resizer2, editorPane, vizPane, 'horizontal');
  makeResizable(hResizer, main, bottomWrap, 'vertical');

  // Размеры по умолчанию.
  applyInitialSizes(problemPane, editorPane, vizPane, bottomWrap);

  // ---------- Перерисовка при изменении размера ----------
  const onLayout = () => {
    editorPanel.layout();
    player.refresh();
  };
  window.addEventListener('resize', onLayout);
  window.addEventListener('algolab:layout', onLayout);

  // Очистка при уходе со страницы.
  setViewCleanup(() => {
    window.removeEventListener('resize', onLayout);
    window.removeEventListener('algolab:layout', onLayout);
    player.dispose();
    editorPanel.dispose();
  });

  // ---------- Кнопки в верхней панели ----------
  const navBtn = el('button', { className: 'btn btn--ghost', text: '📚 Задачи' });
  navBtn.title = 'Список задач';
  navBtn.addEventListener('click', () => openProblemList());
  topbar.bar.querySelector('.topbar__actions')?.insertBefore(navBtn, topbar.bar.querySelector('.topbar__actions')!.firstChild);

  syncThemeButtons();

  // ---------- Действия ----------
  function onCodeChange(code: string): void {
    scheduleSave();
  }

  const scheduleSave = debounce(() => {
    void api.save(problem.slug, editorPanel.getValue()).catch(() => {
      /* тихое автосохранение */
    });
  }, 800);

  async function runCode(): Promise<void> {
    const input = validateInputJson(inputJson);
    if (!input.ok) {
      toast(input.error ?? 'Некорректные входные данные.', 'warning');
      editInput();
      return;
    }
    editorPanel.setBusy(true);
    resultsPanel.setContent('console', resultsPanel.loading('Выполнение…'));
    resultsPanel.activate('console');
    editorPanel.clearErrors();
    editorPanel.clearHighlight();
    try {
      const res = await api.run(problem.slug, editorPanel.getValue(), input.json!, false);
      showRunResult(res);
    } catch (err) {
      toastFromError(err);
      resultsPanel.setContent('console', resultsPanel.state('Ошибка при выполнении.', '⚠️'));
    } finally {
      editorPanel.setBusy(false);
    }
  }

  async function traceCode(): Promise<void> {
    const input = validateInputJson(inputJson);
    if (!input.ok) {
      toast(input.error ?? 'Некорректные входные данные.', 'warning');
      editInput();
      return;
    }
    editorPanel.setBusy(true);
    resultsPanel.activate('trace');
    resultsPanel.setContent('trace', resultsPanel.loading('Трассировка выполнения…'));
    editorPanel.clearErrors();
    try {
      const res = await api.run(problem.slug, editorPanel.getValue(), input.json!, true);
      if (res.trace && res.trace.length) {
        const initialArray = extractInitialArray(input.json!, viz.arrayParam) ?? [];
        const model = buildTraceModel(res.trace, initialArray, {
          arrayParam: viz.arrayParam,
          mode: viz.mode,
          showSorted: problem.category === 'Sorting',
        });
        player.loadModel(model);
        resultsPanel.setContent('trace', renderTraceTab(player.currentFrame));
        if (res.status !== 'Accepted') {
          toast(`Выполнение: ${EXECUTION_STATUS_LABEL[res.status]}.`, 'warning');
        } else {
          toast('Визуализация готова. Используйте плеер для пошагового просмотра.', 'success');
        }
      } else {
        player.clear();
        showRunResult(res);
        resultsPanel.activate('console');
      }
    } catch (err) {
      toastFromError(err);
      resultsPanel.setContent('trace', resultsPanel.state('Не удалось получить трассировку.', '⚠️'));
    } finally {
      editorPanel.setBusy(false);
    }
  }

  async function checkSolution(): Promise<void> {
    editorPanel.setBusy(true);
    editorPanel.clearErrors();
    resultsPanel.setContent('tests', resultsPanel.loading('Проверка по всем тестам…'));
    resultsPanel.activate('tests');
    try {
      const report = await api.check(problem.slug, editorPanel.getValue());
      showCheckReport(report);
      // Обновляем статус в списке задач.
      refreshProblemStatus();
    } catch (err) {
      toastFromError(err);
      resultsPanel.setContent('tests', resultsPanel.state('Ошибка при проверке.', '⚠️'));
    } finally {
      editorPanel.setBusy(false);
    }
  }

  function showRunResult(res: ExecutionResult): void {
    const box = el('div', { className: 'pane__body' });
    const statusClass = res.status === 'Accepted' ? 'console-box--success' : 'console-box--error';
    box.appendChild(el('h4', { className: 'problem__label', text: 'Статус' }));
    box.appendChild(el('div', { className: `console-box ${statusClass}`, text: `${EXECUTION_STATUS_LABEL[res.status] ?? res.status}${res.statusMessage ? ': ' + res.statusMessage : ''}` }));

    if (res.resultJson != null) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Возвращаемое значение' }));
      box.appendChild(el('div', { className: 'console-box', text: formatJson(res.resultJson) }));
    }
    if (res.output) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Вывод' }));
      box.appendChild(el('div', { className: 'console-box', text: res.output }));
    }
    if (res.exceptionMessage || res.exceptionType) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Ошибка' }));
      box.appendChild(el('div', { className: 'console-box console-box--error', text: `${res.exceptionType ?? 'Ошибка'}: ${res.exceptionMessage ?? ''}` }));
      if (res.exceptionLine) {
        box.appendChild(el('div', { className: 'muted mt-2', text: `Строка: ${res.exceptionLine}` }));
      }
    }
    if (res.stats) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Показатели' }));
      box.appendChild(renderStats(res.stats, res.timeMs));
    }
    resultsPanel.setContent('console', box);
    // Подсветка строки ошибки.
    if (res.exceptionLine) {
      editorPanel.showErrors([], res.exceptionLine);
    }
  }

  function showCheckReport(report: TestReport): void {
    const body = el('div', { className: 'pane__body' });

    // Итоговая строка.
    const summary = el('div', { className: 'flex items-center gap-8 mb-2' });
    const statusColor = report.status === 'Accepted' ? 'var(--success)' : 'var(--danger)';
    summary.appendChild(el('span', {
      className: 'badge badge--dot',
      text: EXECUTION_STATUS_LABEL[report.status] ?? report.status,
      style: `color:${statusColor}`,
    }));
    summary.appendChild(el('span', { className: 'muted', text: `Пройдено ${report.passedCount} из ${report.totalCount} тестов` }));
    if (report.score) {
      summary.appendChild(el('span', {
        className: 'badge',
        text: `Баллы: ${report.score.total}/${report.score.maxTotal}`,
      }));
    }
    body.appendChild(summary);

    // Диагностика компиляции.
    if (report.compile.diagnostics.length || report.compile.violations.length) {
      showDiagnostics(report.compile.diagnostics, report.compile.violations);
      editorPanel.showErrors(report.compile.diagnostics);
    }

    // Тесты.
    const list = el('div', { className: 'test-list' });
    for (const t of report.tests) {
      list.appendChild(testItem(t));
    }
    body.appendChild(list);

    resultsPanel.setContent('tests', body);
    resultsPanel.setCount('tests', report.totalCount);
    resultsPanel.setCount('diag', report.compile.diagnostics.length);

    if (report.score) {
      body.appendChild(el('h4', { className: 'problem__label mt-2', text: 'Оценка' }));
      body.appendChild(renderScore(report.score.notes, report.score.needsReview));
    }
  }

  function showDiagnostics(diags: CompileDiagnostic[], violations: string[]): void {
    const body = el('div', { className: 'pane__body' });
    if (!diags.length && !violations.length) {
      body.appendChild(resultsPanel.state('Ошибок нет.', '✅'));
      resultsPanel.setContent('diag', body);
      return;
    }
    for (const v of violations) {
      body.appendChild(el('div', { className: 'diag-item diag-item--warn', text: `Нарушение: ${v}` }));
    }
    for (const d of diags) {
      const item = el('div', { className: 'diag-item' });
      const loc = el('span', { className: 'diag-item__loc', text: `строка ${d.line || 1}, столбец ${d.column || 1}` });
      loc.title = 'Перейти к строке';
      loc.addEventListener('click', () => editorPanel.highlightLine(d.line || 1));
      item.appendChild(loc);
      item.appendChild(el('div', { text: d.message || d.code || 'Ошибка' }));
      body.appendChild(item);
    }
    resultsPanel.setContent('diag', body);
  }

  function renderScore(notes: string[], needsReview: boolean): HTMLElement {
    const wrap = el('div');
    if (needsReview) {
      wrap.appendChild(el('div', { className: 'diag-item diag-item--warn', text: 'Решение требует ручной проверки преподавателем.' }));
    }
    if (notes.length) {
      const ul = el('div');
      for (const n of notes) ul.appendChild(el('div', { className: 'muted', text: `• ${n}` }));
      wrap.appendChild(ul);
    }
    return wrap;
  }

  function testItem(t: import('../api/types').TestCaseResult): HTMLElement {
    const item = el('div', { className: 'test-item' });
    const head = el('button', { className: 'test-item__head', type: 'button' });
    const ok = t.status === 'Accepted';
    head.appendChild(el('span', { className: 'test-item__status', text: ok ? '✅' : '❌' }));
    head.appendChild(el('span', { className: 'test-item__name', text: t.isPublic ? t.name : 'Скрытый тест' }));
    head.appendChild(el('span', { className: 'test-item__cat', text: t.isPublic ? t.category : 'скрытый' }));
    head.appendChild(el('span', { className: 'test-item__time', text: formatTime(t.timeMs) }));
    head.appendChild(el('span', { className: 'test-item__chevron', text: '▾' }));

    const body = el('div', { className: 'test-item__body' });
    body.style.display = 'none';
    const kv = el('div', { className: 'kv' });
    if (t.isPublic) {
      kv.appendChild(el('div', { className: 'kv__k', text: 'Ожидается' }));
      kv.appendChild(el('div', { className: 'kv__v', text: formatJson(t.expected) }));
      kv.appendChild(el('div', { className: 'kv__k', text: 'Получено' }));
      kv.appendChild(el('div', { className: 'kv__v', text: formatJson(t.actual) }));
    } else {
      kv.appendChild(el('div', { className: 'kv__k', text: 'Детали' }));
      kv.appendChild(el('div', { className: 'kv__v muted', text: 'Скрытый тест — детали недоступны.' }));
    }
    if (t.error) {
      kv.appendChild(el('div', { className: 'kv__k', text: 'Ошибка' }));
      kv.appendChild(el('div', { className: 'kv__v', text: t.error }));
    }
    if (t.stats) {
      kv.appendChild(el('div', { className: 'kv__k', text: 'Сравнений' }));
      kv.appendChild(el('div', { className: 'kv__v', text: formatNumber(t.stats.comparisons) }));
    }
    body.appendChild(kv);
    body.appendChild(el('div', { className: 'mt-2' }, [el('span', { className: 'badge', text: EXECUTION_STATUS_LABEL[t.status] ?? t.status })]));

    head.addEventListener('click', () => {
      const open = item.classList.toggle('test-item--open');
      body.style.display = open ? 'block' : 'none';
    });
    item.appendChild(head);
    item.appendChild(body);
    return item;
  }

  function renderStats(stats: import('../api/types').TraceStats, timeMs: number): HTMLElement {
    const grid = el('div', { className: 'stats-grid' });
    const items: [string, string][] = [
      ['Сравнения', formatNumber(stats.comparisons)],
      ['Чтения', formatNumber(stats.arrayReads)],
      ['Записи', formatNumber(stats.arrayWrites)],
      ['Перестановки', formatNumber(stats.swaps)],
      ['Итерации', formatNumber(stats.iterations)],
      ['Вызовы', formatNumber(stats.methodCalls)],
      ['Глубина', formatNumber(stats.maxDepth)],
      ['Время', formatTime(timeMs)],
    ];
    for (const [label, value] of items) {
      const c = el('div', { className: 'stat-card' });
      c.appendChild(el('div', { className: 'stat-card__value', text: value }));
      c.appendChild(el('div', { className: 'stat-card__label', text: label }));
      grid.appendChild(c);
    }
    if (stats.truncated) {
      const w = el('div', { className: 'diag-item diag-item--warn mt-2', text: 'Трассировка была обрезана по лимиту событий.' });
      grid.appendChild(w);
    }
    return grid;
  }

  // ---------- Входные данные ----------
  function editInput(): void {
    let textarea: HTMLTextAreaElement;
    const content = el('div');
    content.appendChild(el('p', { className: 'modal__text mb-2', text: 'JSON-массив аргументов метода. Например, [[5,3,1,4],3] для (int[] array, int target).' }));
    textarea = el('textarea', { className: 'textarea', spellcheck: 'false' });
    textarea.style.minHeight = '140px';
    textarea.value = inputJson;
    content.appendChild(textarea);
    openModal({
      title: 'Входные данные',
      content,
      size: 'md',
      actions: [
        { label: 'Отмена', kind: 'ghost', onClick: (close) => close() },
        {
          label: 'Применить',
          kind: 'primary',
          onClick: (close) => {
            const v = validateInputJson(textarea.value);
            if (!v.ok) {
              toast(v.error ?? 'Некорректный JSON.', 'error');
              return;
            }
            inputJson = v.json!;
            toast('Входные данные обновлены.', 'success');
            close();
          },
        },
      ],
    });
  }

  function randomArray(): void {
    const size = 10 + Math.floor(Math.random() * 6);
    inputJson = randomArrayInput(problem, inputJson, size);
    toast(`Сгенерирован случайный массив из ${size} элементов.`, 'success');
  }

  function resetCode(): void {
    void (async () => {
      const ok = await confirmModal('Сброс кода', 'Вернуть код к исходной заготовке? Несохранённые изменения будут потеряны.', 'Сбросить', 'danger');
      if (ok) {
        editorPanel.setValue(problem.starterCode);
        editorPanel.clearErrors();
        editorPanel.clearHighlight();
        toast('Код сброшен к заготовке.', 'info');
      }
    })();
  }

  function nextProblem(): void {
    const idx = problems.findIndex((p) => p.slug === problem.slug);
    const next = problems[idx + 1];
    if (next) {
      navigate(`/student/${next.slug}`);
    } else {
      toast('Это последняя задача.', 'info');
    }
  }

  function openProblemList(): void {
    const content = el('div', { className: 'submission-list' });
    for (const p of problems) {
      const item = el('button', { className: 'submission-item', type: 'button', style: 'width:100%;cursor:pointer;' });
      const dot = el('span', { className: 'badge badge--dot', text: CELL_STATUS_LABEL[p.status], style: `color:${CELL_STATUS_COLOR[p.status]}` });
      item.appendChild(dot);
      const info = el('div', { className: 'submission-item__info', style: 'text-align:left;' });
      info.appendChild(el('div', { className: 'submission-item__main', text: `${p.order}. ${p.title}` }));
      info.appendChild(el('div', { className: 'submission-item__sub', text: `${p.levelDisplay} · ${p.categoryDisplay}` }));
      item.appendChild(info);
      if (p.slug === problem.slug) {
        item.style.borderColor = 'var(--primary-2)';
      }
      item.addEventListener('click', () => {
        navigate(`/student/${p.slug}`);
      });
      content.appendChild(item);
    }
    openModal({ title: 'Список задач', content, size: 'md' });
  }

  async function refreshProblemStatus(): Promise<void> {
    try {
      problems = await api.problems();
    } catch {
      /* ignore */
    }
  }

  // ---------- Onboarding ----------
  startOnboarding('student', [
    { target: '.pane--problem', title: 'Условие задачи', text: 'Здесь условие, примеры, ограничения и подсказки. Раскрывайте подсказки, если застряли.' },
    { target: '.pane--editor .editor-toolbar', title: 'Редактор', text: 'Пишите решение на C#. Кнопки запускают код, проверяют решение и включают визуализацию.' },
    { target: '.pane--viz', title: 'Визуализация', text: 'Смотрите, как ваш код реально работает: массив, сравнения и изменения отображаются пошагово.' },
    { target: '.pane--bottom', title: 'Результаты', text: 'Здесь результаты тестов, консоль, статистика эффективности и трассировка переменных.' },
  ]);

  return;
}

function parseVizConfig(problem: ProblemView): VizConfig {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(problem.visualization || '{}');
  } catch {
    raw = {};
  }
  const mode = raw.mode === 'cells' ? 'cells' : 'bars';
  const arrayParam =
    typeof raw.arrayParam === 'string' && raw.arrayParam
      ? raw.arrayParam
      : (problem.parameters.find((p) => p.type === 'int[]')?.name ?? 'array');
  return { mode, arrayParam };
}

function applyInitialSizes(
  problemPane: HTMLElement,
  editorHost: HTMLElement,
  vizPane: HTMLElement,
  bottomWrap: HTMLElement,
): void {
  // Оставляем flex-basis из CSS; ничего не переопределяем.
  void problemPane;
  void editorHost;
  void vizPane;
  void bottomWrap;
}
