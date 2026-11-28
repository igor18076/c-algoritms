// Главный экран студента: условие + редактор + визуализация + результаты.
import { api } from '../api/api';
import {
  CELL_STATUS_COLOR,
  CELL_STATUS_LABEL,
  EXECUTION_STATUS_LABEL,
  type ProblemListItem,
  type ProblemView,
  type TestReport,
  type TestCaseResult,
  type ExecutionResult,
  type CompileDiagnostic,
  type TraceStats,
  type SubmissionListItem,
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
  formatDate,
  formatJson,
  formatNumber,
  formatTime,
  validateInputJson,
} from '../core/utils';
import { EditorPanel } from '../student/editorPanel';
import { defaultInputJson, extractInitialArray, randomArrayInput } from '../student/input';
import { renderProblemPanel } from '../student/problem';
import { renderTraceTab, ResultsPanel } from '../student/resultsPanel';
import { buildTraceModel, type Frame, type TraceModel } from '../student/viz/traceModel';
import { renderLegend } from '../student/viz/renderer';
import { renderCallTree } from '../student/viz/callTree';
import { Player } from '../student/viz/player';
import { PredictMode } from '../student/viz/predictMode';
import {
  STATUS_EXPLANATION,
  adjustDiagnosticLines,
  compareJsonValues,
  explainCompileDiagnostic,
  explainRunFailure,
  parseLineFromMessage,
  type Explanation,
} from '../student/explain';

interface VizConfig {
  mode: 'bars' | 'cells';
  arrayParam: string;
}

const TEST_CATEGORY_LABEL: Record<string, string> = {
  Normal: 'обычный',
  Edge: 'граничный',
  Random: 'случайный',
  Large: 'большой',
  Hidden: 'скрытый',
};

type VizView = 'array' | 'tree';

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
  const isSearch = problem.category === 'Search';
  const initialCode = problem.lastCode ?? problem.starterCode;
  let inputJson = defaultInputJson(problem);
  let currentModel: TraceModel | null = null;
  let vizView: VizView = 'array';
  let submissionsLoading = false;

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
    onEditInput: () => editInput(),
    onIndividualInput: () => individualInput(),
    onRandomArray: () => randomArray(),
    onResetCode: () => resetCode(),
    onNextProblem: () => nextProblem(),
    onHelp: () => showHelp(),
  }, onCodeChange);
  editorPanel.setTheme(document.documentElement.getAttribute('data-theme') === 'dark');
  editorPanel.setInputSummary(inputJson);
  const hasNextProblem = problems.findIndex((p) => p.slug === problem.slug) < problems.length - 1;
  editorPanel.setNextEnabled(hasNextProblem, hasNextProblem ? undefined : 'Это последняя задача в списке');
  editorPanel.setSaveState('idle');

  // Визуализация.
  const vizHeader = el('div', { className: 'pane__header viz-header' });
  vizHeader.appendChild(el('span', { className: 'pane__title viz-title', text: 'Визуализация' }));

  const vizTabs = el('div', { className: 'viz-tabs', role: 'tablist', 'aria-label': 'Режим визуализации' });
  const arrayTabBtn = vizTabBtn('Массив', true, () => setVizView('array'));
  const treeTabBtn = vizTabBtn('Вызовы', false, () => setVizView('tree'));
  treeTabBtn.title = 'Дерево вызовов рекурсивного алгоритма';
  treeTabBtn.hidden = true;
  vizTabs.append(arrayTabBtn, treeTabBtn);
  vizHeader.appendChild(vizTabs);

  const modeBadge = el('span', { className: 'badge viz-mode-note', text: viz.mode === 'bars' ? 'вид: столбцы' : 'вид: ячейки' });
  modeBadge.title = 'Способ отрисовки массива, заданный для этой задачи';
  vizPane.appendChild(vizHeader);

  const legendHost = el('div', { className: 'viz-legend-host' });
  renderLegend(legendHost);
  legendHost.appendChild(modeBadge);
  vizPane.appendChild(legendHost);

  const vizBody = el('div', { className: 'viz-body' });
  const vizHost = el('div', { className: 'viz-host' });
  const treeHost = el('div', { className: 'viz-tree-host' });
  treeHost.hidden = true;
  vizBody.append(vizHost, treeHost);
  vizPane.appendChild(vizBody);

  const playerHost = el('div');
  vizPane.appendChild(playerHost);

  // Режим «Предскажи следующий шаг»: тумблер и карточка вопроса рядом с плеером.
  const predictHost = el('div', { className: 'predict-host' });
  vizPane.insertBefore(predictHost, playerHost);

  // Результаты.
  const resultsPanel = new ResultsPanel(bottomWrap);
  resultsPanel.setTabActivationHandler((id) => {
    if (id === 'submissions') void loadSubmissions();
  });

  // ---------- Плеер визуализации ----------
  let player: Player;
  let predictMode: PredictMode | null = null;
  player = new Player({
    host: playerHost,
    renderHost: vizHost,
    mode: viz.mode,
    onFrame: (frame: Frame | null) => {
      editorPanel.highlightLine(frame?.line ?? null);
      resultsPanel.setContent('trace', renderTraceTab(frame, player.getRecentFrames(8)));
      if (vizView === 'tree' && currentModel) {
        renderCallTree(treeHost, currentModel, frame?.index ?? 0, (f) => player.goTo(f));
      }
      predictMode?.onFrame(frame);
    },
    onPlayingChange: () => {
      /* индикация не требуется: иконка плеера меняется сама */
    },
    canAdvance: (from, to) => predictMode?.canAdvance(from, to) ?? true,
  });

  predictMode = new PredictMode({
    host: predictHost,
    player,
    getModel: () => currentModel,
    getSlug: () => problem.slug,
  });

  function setVizView(view: VizView): void {
    vizView = view;
    arrayTabBtn.classList.toggle('viz-tab--active', view === 'array');
    arrayTabBtn.setAttribute('aria-selected', String(view === 'array'));
    treeTabBtn.classList.toggle('viz-tab--active', view === 'tree');
    treeTabBtn.setAttribute('aria-selected', String(view === 'tree'));
    vizHost.hidden = view !== 'array';
    treeHost.hidden = view !== 'tree';
    if (view === 'tree' && currentModel) {
      renderCallTree(treeHost, currentModel, player.currentFrame?.index ?? 0, (f) => player.goTo(f));
    } else {
      player.refresh();
    }
  }

  // ---------- Перетаскивание разделителей ----------
  makeResizable(resizer1, problemPane, editorPane, 'horizontal');
  makeResizable(resizer2, editorPane, vizPane, 'horizontal');
  makeResizable(hResizer, main, bottomWrap, 'vertical');

  // ---------- Перерисовка при изменении размера ----------
  const onLayout = () => {
    editorPanel.layout();
    player.refresh();
    if (vizView === 'tree' && currentModel) {
      renderCallTree(treeHost, currentModel, player.currentFrame?.index ?? 0, (f) => player.goTo(f));
    }
  };
  window.addEventListener('resize', onLayout);
  window.addEventListener('algolab:layout', onLayout);

  // Очистка при уходе со страницы.
  setViewCleanup(() => {
    window.removeEventListener('resize', onLayout);
    window.removeEventListener('algolab:layout', onLayout);
    predictMode?.dispose();
    player.dispose();
    editorPanel.dispose();
  });

  // ---------- Кнопки в верхней панели ----------
  const navBtn = el('button', { className: 'btn btn--ghost', text: '📚 Задачи', title: 'Список задач и прогресс' });
  navBtn.addEventListener('click', () => openProblemList());
  topbar.bar.querySelector('.topbar__actions')?.insertBefore(navBtn, topbar.bar.querySelector('.topbar__actions')!.firstChild);

  syncThemeButtons();

  // ---------- Автосохранение ----------
  let saveState: 'idle' | 'pending' | 'saving' | 'saved' | 'error' = 'idle';
  const persistCode = debounce(() => void doSave(), 900);

  function doSave(): void {
    saveState = 'saving';
    editorPanel.setSaveState('saving');
    api.save(problem.slug, editorPanel.getValue())
      .then(() => {
        saveState = 'saved';
        editorPanel.setSaveState('saved', new Date());
      })
      .catch(() => {
        saveState = 'error';
        editorPanel.setSaveState('error');
      });
  }

  function onCodeChange(): void {
    saveState = 'pending';
    editorPanel.setSaveState('pending');
    persistCode();
  }

  // ---------- Действия ----------
  async function runCode(): Promise<void> {
    const input = validateInputJson(inputJson);
    if (!input.ok) {
      toast(input.error ?? 'Некорректные входные данные.', 'warning');
      editInput();
      return;
    }
    editorPanel.setBusy(true, 'Запуск…');
    resultsPanel.setContent('console', resultsPanel.loading('Выполняем код…', 'Проверяем компиляцию и запускаем решение на выбранных входных данных.'));
    resultsPanel.activate('console');
    editorPanel.clearErrors();
    editorPanel.clearHighlight();
    try {
      const res = await api.run(problem.slug, editorPanel.getValue(), input.json!, false);
      showRunResult(res);
    } catch (err) {
      toastFromError(err);
      resultsPanel.setContent('console', resultsPanel.state('Ошибка при выполнении. Проверьте соединение с сервером.', '⚠️'));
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
    editorPanel.setBusy(true, 'Трассировка…');
    resultsPanel.activate('trace');
    resultsPanel.setContent('trace', resultsPanel.loading('Трассируем выполнение…', 'Записываем каждый шаг: обращения к массиву, сравнения и локальные переменные.'));
    editorPanel.clearErrors();
    try {
      const res = await api.run(problem.slug, editorPanel.getValue(), input.json!, true);
      editorPanel.setBusy(false);
      if (res.trace && res.trace.length) {
        const initialArray = extractInitialArray(input.json!, viz.arrayParam) ?? [];
        const model = buildTraceModel(res.trace, initialArray, {
          arrayParam: viz.arrayParam,
          mode: viz.mode,
          showSorted: problem.category === 'Sorting',
          isSearch,
        });
        currentModel = model;
        treeTabBtn.hidden = !model.hasRecursion || model.callTree.length <= 1;
        treeTabBtn.textContent = `Вызовы (${model.callTree.length})`;
        treeTabBtn.title = `Дерево вызовов: ${model.callTree.length} вызовов, глубина ${model.maxDepth}`;
        if (treeTabBtn.hidden && vizView === 'tree') setVizView('array');
        setVizView(vizView);
        player.loadModel(model);
        predictMode?.setAvailable(true);
        predictMode?.onTraceLoaded();
        resultsPanel.setContent('trace', renderTraceTab(player.currentFrame, player.getRecentFrames(8)));
        resultsPanel.setContent('stats', renderStatsTab(res.stats, res.timeMs, `Трассировка · ${model.frames.length} шагов`));
        if (res.traceTruncated || model.truncated) {
          toast('Трасса очень большая и была сокращена — показаны первые шаги.', 'warning');
        }
        if (res.status !== 'Accepted') {
          showRunExplanation(res);
          resultsPanel.activate('console');
          toast(`Выполнение: ${EXECUTION_STATUS_LABEL[res.status]}. Объяснение — в «Консоли», шаги — во вкладке «Трассировка».`, 'warning');
        } else {
          toast('Визуализация готова. Управляйте шагами плеером или клавишами ← →.', 'success');
        }
      } else {
        player.clear();
        predictMode?.setAvailable(false);
        currentModel = null;
        treeTabBtn.hidden = true;
        setVizView('array');
        showRunResult(res);
      }
    } catch (err) {
      editorPanel.setBusy(false);
      toastFromError(err);
      resultsPanel.setContent('trace', resultsPanel.state('Не удалось получить трассировку. Попробуйте ещё раз.', '⚠️'));
    }
  }

  async function checkSolution(): Promise<void> {
    editorPanel.setBusy(true, 'Проверка…');
    editorPanel.clearErrors();
    resultsPanel.setContent('tests', resultsPanel.loading('Проверяем решение…', 'Запускаем открытые и скрытые тесты задачи. Это может занять несколько секунд.'));
    resultsPanel.activate('tests');
    resultsPanel.clearContent('diag');
    resultsPanel.setCount('diag', 0);
    try {
      const report = await api.check(problem.slug, editorPanel.getValue());
      showCheckReport(report);
      resultsPanel.clearContent('submissions');
      void refreshProblemStatus();
    } catch (err) {
      toastFromError(err);
      resultsPanel.setContent('tests', resultsPanel.state('Не удалось выполнить проверку. Проверьте соединение с сервером.', '⚠️'));
    } finally {
      editorPanel.setBusy(false);
    }
  }

  function showRunExplanation(res: ExecutionResult): void {
    const expl = explainRunFailure(res);
    if (!expl) return;
    const box = el('div', { className: 'pane__body' });
    box.appendChild(renderStatusBanner(res.status, res.statusMessage || EXECUTION_STATUS_LABEL[res.status]));
    box.appendChild(renderExplanation(expl));
    box.appendChild(el('div', { className: 'muted mt-2', text: 'Шаги выполнения до сбоя доступны во вкладке «Трассировка», а текущий кадр — в плеере визуализации.' }));
    if (res.status === 'CompilationError') {
      const line = parseLineFromMessage(res.statusMessage).line;
      const pseudo: CompileDiagnostic = {
        severity: 'Error',
        line: line ?? 1,
        column: 1,
        message: parseLineFromMessage(res.statusMessage).text,
        code: '',
        isError: true,
      };
      const adjusted = adjustDiagnosticLines([pseudo], editorPanel.getValue());
      editorPanel.showErrors(adjusted);
      resultsPanel.setContent('diag', renderDiagnostics(adjusted, []));
      resultsPanel.setCount('diag', 1);
    }
    resultsPanel.setContent('console', box);
  }

  function showRunResult(res: ExecutionResult): void {
    const box = el('div', { className: 'pane__body' });
    const ok = res.status === 'Accepted';
    const statusClass = ok ? 'console-box--success' : 'console-box--error';

    box.appendChild(renderStatusBanner(res.status, res.statusMessage || EXECUTION_STATUS_LABEL[res.status]));

    const expl = explainRunFailure(res);
    if (expl) box.appendChild(renderExplanation(expl));

    // Сравнение с ожидаемым результатом, если входные данные совпадают
    // с одним из открытых тестов.
    if (ok) {
      const match = findMatchingPublicTest(inputJson);
      if (match) {
        const same = compareJsonValues(match.expected, res.resultJson ?? null);
        if (same != null) {
          const verdict = el('div', { className: `verdict verdict--${same ? 'ok' : 'bad'}` });
          verdict.appendChild(el('span', { className: 'verdict__icon', text: same ? '✅' : '❌' }));
          verdict.appendChild(el('span', {
            className: 'verdict__text',
            text: same
              ? `Совпадает с открытым тестом «${match.name}»: ожидалось ${formatJson(match.expected)}`
              : `Не совпадает с открытым тестом «${match.name}»: ожидалось ${formatJson(match.expected)}, получено ${formatJson(res.resultJson)}`,
          }));
          box.appendChild(verdict);
        }
      } else {
        box.appendChild(el('div', { className: 'muted mt-2', text: 'Свободный запуск на ваших входных данных. Чтобы проверить решение по автотестам, нажмите «✔ Проверить».' }));
      }
    }

    if (res.resultJson != null) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Возвращаемое значение' }));
      box.appendChild(el('div', { className: 'console-box', text: formatJson(res.resultJson) }));
    }
    if (res.output) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Вывод' }));
      box.appendChild(el('div', { className: 'console-box', text: res.output }));
    }
    if (res.exceptionMessage || res.exceptionType) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Технические детали' }));
      box.appendChild(el('div', { className: 'console-box console-box--error', text: `${res.exceptionType ?? 'Ошибка'}: ${res.exceptionMessage ?? ''}` }));
      if (res.exceptionLine) {
        box.appendChild(el('div', { className: 'muted mt-2', text: `Строка: ${res.exceptionLine}` }));
      }
    }
    if (res.stats) {
      box.appendChild(el('h4', { className: 'problem__label', text: 'Показатели' }));
      box.appendChild(renderStatsGrid(res.stats, res.timeMs));
      resultsPanel.setContent('stats', renderStatsTab(res.stats, res.timeMs, 'Результат запуска'));
    }
    if (res.exceptionLine) {
      editorPanel.showErrors([], res.exceptionLine);
      editorPanel.highlightLine(res.exceptionLine);
    }
    if (res.status === 'CompilationError') {
      const parsed = parseLineFromMessage(res.statusMessage);
      const pseudo: CompileDiagnostic = {
        severity: 'Error',
        line: parsed.line ?? 1,
        column: 1,
        message: parsed.text,
        code: '',
        isError: true,
      };
      const adjusted = adjustDiagnosticLines([pseudo], editorPanel.getValue());
      editorPanel.showErrors(adjusted);
      if (adjusted[0].line) editorPanel.highlightLine(adjusted[0].line);
      resultsPanel.setContent('diag', renderDiagnostics(adjusted, []));
      resultsPanel.setCount('diag', 1);
    }
    resultsPanel.setContent('console', box);
    resultsPanel.activate('console');
  }

  function showCheckReport(report: TestReport): void {
    const body = el('div', { className: 'pane__body' });
    const statusColor = report.status === 'Accepted' ? 'var(--success)' : 'var(--danger)';
    const summary = el('div', { className: 'result-summary' });
    summary.appendChild(el('span', {
      className: 'badge badge--dot',
      text: EXECUTION_STATUS_LABEL[report.status] ?? report.status,
      style: `color:${statusColor}`,
    }));
    summary.appendChild(el('span', { className: 'muted', text: `Пройдено ${report.passedCount} из ${report.totalCount} тестов` }));
    if (report.hiddenCount > 0) {
      summary.appendChild(el('span', { className: 'badge', text: `скрытых: ${report.hiddenCount}` }));
    }
    if (report.score) {
      summary.appendChild(el('span', { className: 'badge', text: `Баллы: ${report.score.total}/${report.score.maxTotal}` }));
    }
    body.appendChild(summary);

    // Человеческое объяснение итога.
    const explText = STATUS_EXPLANATION[report.status];
    if (explText) {
      body.appendChild(el('div', { className: `explain explain--${report.status === 'Accepted' ? 'ok' : 'warn'}` }, [
        el('div', { className: 'explain__title', text: report.status === 'Accepted' ? 'Решение принято' : 'Что это значит' }),
        el('div', { className: 'explain__what', text: explText }),
      ]));
    }

    // Диагностика компиляции.
    if (report.compile.diagnostics.length || report.compile.violations.length) {
      const diags = adjustDiagnosticLines(report.compile.diagnostics, editorPanel.getValue());
      const diagNode = renderDiagnostics(diags, report.compile.violations);
      resultsPanel.setContent('diag', diagNode);
      resultsPanel.setCount('diag', diags.length + report.compile.violations.length);
      editorPanel.showErrors(diags);
      if (diags.length) {
        const first = diags.find((d) => d.isError) ?? diags[0];
        editorPanel.highlightLine(first.line || 1);
      }
    } else {
      resultsPanel.setContent('diag', resultsPanel.state('Ошибок компиляции нет — код успешно собран.', '✅'));
      resultsPanel.setCount('diag', 0);
    }

    // Тесты.
    const list = el('div', { className: 'test-list' });
    let firstFailed = true;
    for (const t of report.tests) {
      const expand = t.status !== 'Accepted' && firstFailed && t.isPublic;
      if (t.status !== 'Accepted' && t.isPublic) firstFailed = false;
      list.appendChild(testItem(t, expand));
    }
    body.appendChild(list);

    if (report.score) {
      body.appendChild(el('h4', { className: 'problem__label mt-2', text: 'Оценка' }));
      body.appendChild(renderScore(report.score.notes, report.score.needsReview, report.score));
    }

    resultsPanel.setContent('tests', body);
    resultsPanel.setCount('tests', report.totalCount);

    // Статистика по тестам.
    resultsPanel.setContent('stats', renderCheckStats(report));

    // При ошибке компиляции автоматически открываем диагностику — это самое важное.
    if (report.status === 'CompilationError') {
      resultsPanel.activate('diag');
      toast('Код не скомпилировался. Открыта вкладка «Диагностика» с пояснением.', 'error');
    } else {
      resultsPanel.activate('tests');
      if (report.status === 'Accepted') toast(`Решение принято: ${report.passedCount} из ${report.totalCount} тестов.`, 'success');
      else toast(`Пройдено ${report.passedCount} из ${report.totalCount} тестов. Разверните упавшие тесты, чтобы увидеть разницу.`, 'warning');
    }
  }

  function renderDiagnostics(diags: CompileDiagnostic[], violations: string[]): HTMLElement {
    const body = el('div', { className: 'pane__body diag-list' });
    if (!diags.length && !violations.length) {
      body.appendChild(resultsPanel.state('Ошибок нет.', '✅'));
      return body;
    }
    if (violations.length) {
      body.appendChild(el('div', { className: 'explain explain--warn' }, [
        el('div', { className: 'explain__title', text: 'Использованы запрещённые в задаче конструкции' }),
        el('div', { className: 'explain__what', text: 'Решение содержит методы или конструкции, которые нельзя применять в этой задаче. Реализуйте алгоритм вручную.' }),
      ]));
      for (const v of violations) {
        body.appendChild(el('div', { className: 'diag-item diag-item--warn', text: `Нарушение: ${v}` }));
      }
    }
    for (const d of diags) {
      const expl = explainCompileDiagnostic(d);
      const item = el('div', { className: 'diag-card' });
      const head = el('div', { className: 'diag-card__head' });
      head.appendChild(el('span', { className: 'diag-card__title', text: expl.title }));
      const loc = el('button', { className: 'diag-card__loc', type: 'button', text: `строка ${d.line || 1}, столбец ${d.column || 1}` });
      loc.title = 'Перейти к строке с ошибкой';
      loc.addEventListener('click', () => {
        editorPanel.highlightLine(d.line || 1);
        editorPanel.focus();
      });
      head.appendChild(loc);
      item.appendChild(head);
      item.appendChild(el('div', { className: 'diag-card__what', text: expl.what }));
      if (expl.how.length) {
        const ul = el('ul', { className: 'diag-card__how' });
        for (const h of expl.how) ul.appendChild(el('li', { text: h }));
        item.appendChild(ul);
      }
      if (expl.tech) {
        item.appendChild(el('div', { className: 'diag-card__tech', text: expl.tech }));
      }
      body.appendChild(item);
    }
    return body;
  }

  function renderExplanation(expl: Explanation): HTMLElement {
    const box = el('div', { className: 'explain explain--warn' });
    box.appendChild(el('div', { className: 'explain__title', text: expl.title }));
    box.appendChild(el('div', { className: 'explain__what', text: expl.what }));
    if (expl.how.length) {
      const ul = el('ul', { className: 'explain__how' });
      for (const h of expl.how) ul.appendChild(el('li', { text: h }));
      box.appendChild(ul);
    }
    if (expl.tech) {
      const details = el('details', { className: 'explain__tech' });
      details.appendChild(el('summary', { text: 'Технические детали' }));
      details.appendChild(el('div', { className: 'mono', text: expl.tech }));
      box.appendChild(details);
    }
    return box;
  }

  function renderStatusBanner(status: ExecutionResult['status'], message: string): HTMLElement {
    const ok = status === 'Accepted';
    const banner = el('div', { className: `status-banner status-banner--${ok ? 'ok' : 'error'}` });
    banner.appendChild(el('span', { className: 'status-banner__icon', text: ok ? '✅' : '⚠️' }));
    const textWrap = el('div', { className: 'status-banner__text' });
    textWrap.appendChild(el('div', { className: 'status-banner__title', text: EXECUTION_STATUS_LABEL[status] ?? status }));
    textWrap.appendChild(el('div', { className: 'status-banner__sub', text: message }));
    banner.appendChild(textWrap);
    return banner;
  }

  function renderScore(notes: string[], needsReview: boolean, score?: TestReport['score']): HTMLElement {
    const wrap = el('div', { className: 'score-wrap' });
    if (score) {
      const grid = el('div', { className: 'score-grid' });
      const items: [string, string][] = [
        ['Корректность', `${score.correctness}`],
        ['Алгоритм', `${score.algorithm}`],
        ['Эффективность', `${score.efficiency}`],
        ['Итого', `${score.total}/${score.maxTotal}`],
      ];
      for (const [label, value] of items) {
        const c = el('div', { className: 'score-card' });
        c.appendChild(el('div', { className: 'score-card__value', text: value }));
        c.appendChild(el('div', { className: 'score-card__label', text: label }));
        grid.appendChild(c);
      }
      wrap.appendChild(grid);
    }
    if (needsReview) {
      wrap.appendChild(el('div', { className: 'diag-item diag-item--warn', text: 'Решение требует ручной проверки преподавателем.' }));
    }
    if (notes.length) {
      for (const n of notes) wrap.appendChild(el('div', { className: 'muted', text: `• ${n}` }));
    }
    return wrap;
  }

  function testItem(t: TestCaseResult, expand = false): HTMLElement {
    const item = el('div', { className: `test-item${expand ? ' test-item--open' : ''}` });
    const head = el('button', { className: 'test-item__head', type: 'button' });
    const ok = t.status === 'Accepted';
    head.appendChild(el('span', { className: 'test-item__status', text: ok ? '✅' : '❌' }));
    head.appendChild(el('span', { className: 'test-item__name', text: t.isPublic ? t.name : 'Скрытый тест' }));
    head.appendChild(el('span', { className: 'test-item__cat', text: t.isPublic ? (TEST_CATEGORY_LABEL[t.category] ?? t.category) : 'скрытый' }));
    head.appendChild(el('span', { className: 'badge', text: EXECUTION_STATUS_LABEL[t.status] ?? t.status }));
    head.appendChild(el('span', { className: 'test-item__time', text: formatTime(t.timeMs) }));
    head.appendChild(el('span', { className: 'test-item__chevron', text: '▾' }));

    const body = el('div', { className: 'test-item__body' });
    body.style.display = expand ? 'block' : 'none';
    if (t.isPublic) {
      const kv = el('div', { className: 'kv' });
      kv.appendChild(el('div', { className: 'kv__k', text: 'Ожидается' }));
      kv.appendChild(el('div', { className: 'kv__v', text: formatJson(t.expected) }));
      kv.appendChild(el('div', { className: 'kv__k', text: 'Получено' }));
      kv.appendChild(el('div', { className: `kv__v${ok ? '' : ' kv__v--wrong'}`, text: formatJson(t.actual) }));
      body.appendChild(kv);
    } else {
      body.appendChild(el('div', { className: 'muted', text: 'Скрытый тест — детали недоступны. Проверьте общее поведение решения на граничных случаях.' }));
    }
    if (t.error) {
      body.appendChild(el('div', { className: 'console-box console-box--error mt-2', text: t.error }));
    }
    if (t.stats) {
      body.appendChild(el('div', { className: 'muted mt-2', text: `Сравнений: ${formatNumber(t.stats.comparisons)} · чтений: ${formatNumber(t.stats.arrayReads)} · записей: ${formatNumber(t.stats.arrayWrites)}` }));
    }

    head.addEventListener('click', () => {
      const open = item.classList.toggle('test-item--open');
      body.style.display = open ? 'block' : 'none';
    });
    item.appendChild(head);
    item.appendChild(body);
    return item;
  }

  function renderStatsGrid(stats: TraceStats, timeMs: number): HTMLElement {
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
      grid.appendChild(el('div', { className: 'diag-item diag-item--warn mt-2', text: 'Трассировка была обрезана по лимиту событий.' }));
    }
    return grid;
  }

  function renderStatsTab(stats: TraceStats | null | undefined, timeMs: number, note: string): HTMLElement {
    const body = el('div', { className: 'pane__body' });
    if (!stats) {
      body.appendChild(resultsPanel.state('Показателей пока нет. Запустите код или проверку.', '📈'));
      return body;
    }
    body.appendChild(el('div', { className: 'muted mb-2', text: note }));
    body.appendChild(renderStatsGrid(stats, timeMs));
    return body;
  }

  function renderCheckStats(report: TestReport): HTMLElement {
    const body = el('div', { className: 'pane__body' });
    const withStats = report.tests.filter((t) => t.stats);
    if (!withStats.length) {
      body.appendChild(resultsPanel.state('Счётчики появятся после полноценной проверки.', '📈'));
      return body;
    }
    const sum: TraceStats = {
      comparisons: 0,
      arrayReads: 0,
      arrayWrites: 0,
      swaps: 0,
      iterations: 0,
      methodCalls: 0,
      maxDepth: 0,
      events: 0,
      truncated: false,
    };
    let time = 0;
    for (const t of withStats) {
      const s = t.stats!;
      sum.comparisons += s.comparisons;
      sum.arrayReads += s.arrayReads;
      sum.arrayWrites += s.arrayWrites;
      sum.swaps += s.swaps;
      sum.iterations += s.iterations;
      sum.methodCalls += s.methodCalls;
      sum.maxDepth = Math.max(sum.maxDepth, s.maxDepth);
      sum.events += s.events;
      time += t.timeMs;
    }
    body.appendChild(el('div', { className: 'muted mb-2', text: `Суммарно по ${withStats.length} тестам с доступной статистикой.` }));
    body.appendChild(renderStatsGrid(sum, time));
    return body;
  }

  // ---------- Входные данные ----------
  function setInput(next: string, message: string, kind: 'success' | 'info' = 'success'): void {
    inputJson = next;
    editorPanel.setInputSummary(inputJson);
    invalidateViz();
    toast(message, kind);
  }

  function invalidateViz(): void {
    player.clear();
    predictMode?.setAvailable(false);
    currentModel = null;
    treeTabBtn.hidden = true;
    setVizView('array');
    // Результаты запуска и трассировка относились к прежним входным данным
    // и больше не актуальны — показываем стартовые подсказки.
    resultsPanel.clearContent('console');
    resultsPanel.clearContent('trace');
    resultsPanel.clearContent('stats');
  }

  function editInput(): void {
    let textarea: HTMLTextAreaElement;
    const content = el('div');
    content.appendChild(el('p', {
      className: 'modal__text mb-2',
      text: 'JSON-массив аргументов метода. Например, [[5,3,1,4],3] для (int[] array, int target). Именно эти значения будут использованы в «Запустить» и «Визуализации».',
    }));
    const paramsHint = problem.parameters.map((p) => `${p.type} ${p.name}`).join(', ');
    content.appendChild(el('div', { className: 'muted mb-2 mono', text: `Аргументы: ${paramsHint}` }));
    textarea = el('textarea', { className: 'textarea', spellcheck: 'false' });
    textarea.style.minHeight = '160px';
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
            setInput(v.json!, 'Входные данные обновлены. Запустите код или визуализацию заново.');
            close();
          },
        },
      ],
    });
  }

  function randomArray(): void {
    const size = 10 + Math.floor(Math.random() * 6);
    setInput(randomArrayInput(problem, inputJson, size), `Сгенерирован случайный массив из ${size} элементов. Запустите код или визуализацию.`);
  }

  // Индивидуальный воспроизводимый набор входных данных (одинаковый при повторной загрузке).
  function individualInput(): void {
    void (async () => {
      try {
        const res = await api.individualInput(problem.slug);
        const v = validateInputJson(res.inputJson);
        if (!v.ok) {
          toast(v.error ?? 'Некорректный JSON.', 'error');
          return;
        }
        setInput(v.json!, 'Загружен ваш индивидуальный набор данных. Запустите код или визуализацию.');
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Не удалось загрузить индивидуальный набор.', 'error');
      }
    })();
  }

  function resetCode(): void {
    void (async () => {
      const ok = await confirmModal('Сброс кода', 'Вернуть код к исходной заготовке? Текущие изменения будут потеряны (автосохранение перезапишет сохранённый код).', 'Сбросить', 'danger');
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
    const solved = problems.filter((p) => p.status === 'Solved').length;
    content.appendChild(el('div', { className: 'muted mb-2', text: `Решено ${solved} из ${problems.length}. Выберите задачу:` }));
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
        item.appendChild(el('span', { className: 'badge', text: 'текущая' }));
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
      const idx = problems.findIndex((p) => p.slug === problem.slug);
      editorPanel.setNextEnabled(idx >= 0 && idx < problems.length - 1, idx === problems.length - 1 ? 'Это последняя задача в списке' : undefined);
    } catch {
      /* ignore */
    }
  }

  // ---------- Попытки ----------
  async function loadSubmissions(): Promise<void> {
    if (submissionsLoading) return;
    submissionsLoading = true;
    resultsPanel.setContent('submissions', resultsPanel.loading('Загружаем историю попыток…'));
    try {
      const subs = await api.submissions(problem.slug);
      resultsPanel.setContent('submissions', renderSubmissions(subs));
    } catch (err) {
      toastFromError(err);
      resultsPanel.setContent('submissions', resultsPanel.state('Не удалось загрузить историю попыток.', '⚠️'));
    } finally {
      submissionsLoading = false;
    }
  }

  function renderSubmissions(subs: SubmissionListItem[]): HTMLElement {
    const body = el('div', { className: 'pane__body' });
    if (!subs.length) {
      body.appendChild(resultsPanel.state('Попыток пока нет. Нажмите «✔ Проверить», чтобы отправить решение на проверку.', '🗂️'));
      return body;
    }
    const list = el('div', { className: 'submission-list' });
    for (const s of subs) {
      const item = el('div', { className: 'submission-item' });
      item.appendChild(el('span', { className: 'badge badge--dot', text: EXECUTION_STATUS_LABEL[s.status] ?? s.status, style: `color:${s.status === 'Accepted' ? 'var(--success)' : 'var(--danger)'}` }));
      const info = el('div', { className: 'submission-item__info' });
      info.appendChild(el('div', { className: 'submission-item__main', text: `${s.passedCount} из ${s.totalCount} тестов` }));
      info.appendChild(el('div', { className: 'submission-item__sub', text: formatDate(s.createdAt) }));
      item.appendChild(info);
      item.appendChild(el('span', { className: 'submission-item__score', text: `${s.score ?? 0} б.` }));
      list.appendChild(item);
    }
    body.appendChild(list);
    return body;
  }

  // ---------- Справка ----------
  function showHelp(): void {
    const content = el('div', { className: 'help' });
    const sections: [string, string][] = [
      ['▶ Запустить', 'Выполняет код только на ваших входных данных и показывает возвращаемое значение. Автотесты не запускаются.'],
      ['✔ Проверить', 'Запускает решение на всех тестах задачи (открытых и скрытых) и показывает результат, оценку и разбор ошибок.'],
      ['🎬 Визуализация', 'Выполняет код с трассировкой и показывает каждый шаг: состояние массива, переменные, текущую строку и журнал операций.'],
      ['🧠 Режим предсказания', 'Останавливает визуализацию перед сравнением, изменением переменной, строкой или возвратом и просит предсказать следующий шаг. Ответ проверяется по фактической трассе.'],
      ['✏ Данные', 'Открывает редактор входных данных (JSON-аргументы метода). Входные данные видны в строке под кнопками.'],
      ['🧑 Мой набор', 'Загружает ваш индивидуальный (воспроизводимый) набор входных данных — одинаковый при повторных загрузках.'],
      ['🎲 Массив', 'Подставляет случайный массив в входные данные.'],
      ['↺ Сброс', 'Возвращает код к исходной заготовке.'],
      ['Далее →', 'Переход к следующей задаче списка.'],
      ['💾 Автосохранение', 'Код сохраняется на сервере автоматически; индикатор показывает состояние сохранения.'],
    ];
    for (const [title, text] of sections) {
      const row = el('div', { className: 'help__row' });
      row.appendChild(el('div', { className: 'help__title', text: title }));
      row.appendChild(el('div', { className: 'help__text', text }));
      content.appendChild(row);
    }
    content.appendChild(el('div', { className: 'help__foot', text: 'Подсказка: в плеере визуализации работают клавиши ← → (шаг), Пробел (пауза/воспроизведение), Home/End (начало/конец).' }));
    openModal({ title: 'Как работать с экраном решения', content, size: 'md' });
  }

  function findMatchingPublicTest(input: string): { name: string; expected: string } | null {
    const normalized = input.replace(/\s+/g, '');
    for (const t of problem.publicTests) {
      if (t.input.replace(/\s+/g, '') === normalized) return { name: t.name, expected: t.expected };
    }
    return null;
  }

  // ---------- Onboarding ----------
  startOnboarding('student', [
    { target: '.pane--problem', title: 'Условие задачи', text: 'Здесь условие, примеры, ограничения и подсказки. Раскрывайте подсказки, если застряли.' },
    { target: '.pane--editor .editor-toolbar', title: 'Три главных действия', text: '«Запустить» — на ваших данных, «Проверить» — все тесты, «Визуализация» — пошаговое исполнение.' },
    { target: '.pane--viz', title: 'Визуализация', text: 'Смотрите, как ваш код реально работает: массив, сравнения и изменения отображаются пошагово.' },
    { target: '.pane--bottom', title: 'Результаты', text: 'Здесь результаты тестов, консоль, статистика эффективности и трассировка переменных.' },
  ]);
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

function vizTabBtn(label: string, active: boolean, onClick: () => void): HTMLButtonElement {
  const btn = el('button', {
    className: `viz-tab${active ? ' viz-tab--active' : ''}`,
    type: 'button',
    role: 'tab',
    'aria-selected': String(active),
    text: label,
  });
  btn.addEventListener('click', onClick);
  return btn;
}
