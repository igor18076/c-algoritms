// Раздел «Задания»: список с поиском, создание/редактирование (TaskSeed),
// архивирование и восстановление.
import type { ProblemCategory, ProblemLevel } from '../api/types';
import {
  teacherApi,
  type ProblemEditorView,
  type TaskSeedPayload,
  type TestCaseEditorView,
  type TestCaseSeedPayload,
} from '../api/teacher';
import { confirmModal, openModal } from '../core/modal';
import { toast, toastFromError } from '../core/toast';
import { el } from '../core/utils';
import type { TeacherContext, TeacherSection } from './teacher-ui';
import {
  categoryBadge,
  categoryLabel,
  checkboxEl,
  countLabel,
  emptyState,
  errorState,
  fieldWrap,
  formSection,
  inputEl,
  levelBadge,
  levelLabel,
  loadingState,
  sectionHead,
  selectEl,
  setBusy,
  textareaEl,
} from './teacher-ui';

type ArchiveFilter = 'all' | 'active' | 'archived';

const LEVELS: ProblemLevel[] = ['Beginner', 'Basic', 'Intermediate', 'Advanced'];
const CATEGORIES: ProblemCategory[] = ['Search', 'Sorting', 'Array'];

export function createProblemsSection(ctx: TeacherContext): TeacherSection {
  let mounted = false;
  let host: HTMLElement | null = null;
  let problems: ProblemEditorView[] = [];
  let search = '';
  let filter: ArchiveFilter = 'all';

  let listHost: HTMLElement;
  let metaLabel: HTMLElement;
  let searchInput: HTMLInputElement;
  let filterSelect: HTMLSelectElement;

  async function load(force = false): Promise<void> {
    if (!mounted) return;
    if (!problems.length) listHost.replaceChildren(loadingState('Загрузка заданий…'));
    try {
      problems = await ctx.loadProblems(force);
      if (!mounted) return;
      render();
    } catch (err) {
      if (!mounted) return;
      listHost.replaceChildren(
        errorState(err instanceof Error ? err.message : 'Ошибка загрузки заданий.', () => void load(true)),
      );
    }
  }

  function filtered(): ProblemEditorView[] {
    const q = search.trim().toLowerCase();
    return problems.filter((p) => {
      if (filter === 'active' && p.archived) return false;
      if (filter === 'archived' && !p.archived) return false;
      if (!q) return true;
      return [p.title, p.slug, p.levelDisplay, p.categoryDisplay, p.methodName]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }

  function render(): void {
    listHost.replaceChildren();
    const items = filtered();
    metaLabel.textContent = `Показано ${items.length} из ${countLabel(problems.length, 'задания', 'заданий', 'заданий')}`;
    if (!items.length) {
      listHost.appendChild(
        emptyState(
          '🧩',
          problems.length ? 'Ничего не найдено' : 'Заданий пока нет',
          problems.length ? 'Измените поисковый запрос или фильтр.' : 'Создайте первое задание кнопкой «Создать задание».',
        ),
      );
      return;
    }

    const panel = el('div', { className: 'teacher-panel' });
    const scroll = el('div', { className: 'teacher-table-wrap' });
    const table = el('table', { className: 'teacher-table teacher-problems-table' });
    const thead = el('thead');
    const headRow = el('tr');
    for (const title of ['Задание', 'Уровень', 'Категория', 'Тесты', 'Статус', 'Действия']) {
      headRow.appendChild(el('th', { text: title }));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = el('tbody');
    for (const p of items) {
      const tr = el('tr', { 'data-testid': 'problem-row', 'data-slug': p.slug });
      if (p.archived) tr.classList.add('teacher-problem-row--archived');

      const titleTd = el('td', { className: 'teacher-problem-title' });
      titleTd.appendChild(el('div', { className: 'teacher-problem-title__name', text: p.title }));
      const sub = el('div', { className: 'teacher-problem-title__slug' });
      sub.appendChild(el('span', { className: 'mono', text: p.slug }));
      sub.appendChild(el('span', { className: 'teacher-dot', text: '·' }));
      sub.appendChild(el('span', { text: `#${p.order}` }));
      titleTd.appendChild(sub);
      tr.appendChild(titleTd);

      const levelTd = el('td');
      levelTd.appendChild(levelBadge(p.level, p.levelDisplay));
      tr.appendChild(levelTd);

      const categoryTd = el('td');
      categoryTd.appendChild(categoryBadge(p.category, p.categoryDisplay));
      tr.appendChild(categoryTd);

      const testsTd = el('td', { className: 'teacher-cell--center' });
      testsTd.appendChild(el('span', { className: 'badge', text: String(p.tests.length) }));
      tr.appendChild(testsTd);

      const statusTd = el('td');
      if (p.archived) {
        const b = el('span', { className: 'badge', text: 'В архиве' });
        b.style.color = 'var(--text-3)';
        statusTd.appendChild(b);
      } else {
        const b = el('span', { className: 'badge badge--dot', text: 'Активно' });
        b.style.color = 'var(--success)';
        statusTd.appendChild(b);
      }
      tr.appendChild(statusTd);

      const actionsTd = el('td', { className: 'teacher-row-actions' });
      const editBtn = el('button', {
        className: 'btn btn--ghost btn--sm',
        text: '✏️ Изменить',
        title: 'Редактировать задание',
      });
      editBtn.addEventListener('click', () => openEditor(p));
      actionsTd.appendChild(editBtn);

      if (p.archived) {
        const restoreBtn = el('button', {
          className: 'btn btn--ghost btn--sm',
          text: '↩ Восстановить',
          title: 'Вернуть задание из архива',
          'data-testid': 'problem-restore',
        });
        restoreBtn.addEventListener('click', () => void setArchived(p, false, restoreBtn));
        actionsTd.appendChild(restoreBtn);
      } else {
        const archiveBtn = el('button', {
          className: 'btn btn--ghost btn--sm',
          text: '🗄 В архив',
          title: 'Скрыть задание от студентов',
          'data-testid': 'problem-archive',
        });
        archiveBtn.addEventListener('click', () => void setArchived(p, true, archiveBtn));
        actionsTd.appendChild(archiveBtn);
      }
      tr.appendChild(actionsTd);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    panel.appendChild(scroll);
    listHost.appendChild(panel);
  }

  async function setArchived(problem: ProblemEditorView, archived: boolean, button: HTMLButtonElement): Promise<void> {
    if (archived) {
      const ok = await confirmModal(
        'Архивировать задание?',
        `Задание «${problem.title}» будет скрыто от студентов. Его можно вернуть из архива в любой момент.`,
        'Архивировать',
        'danger',
      );
      if (!ok) return;
    }
    setBusy(button, true, '…');
    try {
      await teacherApi.archiveProblem(problem.slug, archived);
      ctx.invalidateProblems();
      toast(archived ? 'Задание отправлено в архив.' : 'Задание восстановлено.', 'success');
      await load(true);
    } catch (err) {
      toastFromError(err);
      setBusy(button, false);
    }
  }

  function openEditor(problem: ProblemEditorView | null): void {
    const isNew = problem === null;
    const draft = problem ?? emptyProblem();
    const content = el('div', { className: 'teacher-form' });

    const errorBox = el('div', { className: 'teacher-form-error', role: 'alert' });
    errorBox.hidden = true;
    content.appendChild(errorBox);

    // ---------- Основное ----------
    const mainGrid = el('div', { className: 'teacher-form-grid' });
    const slugInput = inputEl({ value: draft.slug, placeholder: 'my-problem', name: 'slug' });
    slugInput.id = 'problem-slug';
    const titleInput = inputEl({ value: draft.title, placeholder: 'Название задания', name: 'title' });
    titleInput.id = 'problem-title';
    const levelSelect = selectEl(
      LEVELS.map((level) => ({ value: level, label: levelLabel(level) })),
      draft.level,
    );
    const categorySelect = selectEl(
      CATEGORIES.map((category) => ({ value: category, label: categoryLabel(category) })),
      draft.category,
    );
    const orderInput = inputEl({ type: 'number', value: String(draft.order || 0), min: '0', step: '1' });
    orderInput.id = 'problem-order';
    const complexityInput = inputEl({ value: draft.complexity ?? '', placeholder: 'O(log n)' });
    mainGrid.append(
      fieldWrap('Slug (латиница, цифры, - и _)', slugInput, 'Используется в адресе задания. После создания можно менять.'),
      fieldWrap('Название', titleInput),
      fieldWrap('Уровень', levelSelect),
      fieldWrap('Категория', categorySelect),
      fieldWrap('Порядок', orderInput, '0 — в конец списка'),
      fieldWrap('Сложность', complexityInput, 'Необязательно, например O(n log n)'),
    );
    content.appendChild(formSection('Основное', mainGrid));

    // ---------- Условие ----------
    const descGrid = el('div', { className: 'teacher-form-grid' });
    const description = textareaEl({ value: draft.description, rows: 3, placeholder: 'Краткое описание задания' });
    const formal = textareaEl({ value: draft.formalStatement, rows: 3, placeholder: 'Формальная постановка задачи' });
    const inputFormat = textareaEl({ value: draft.inputFormat, rows: 2, placeholder: 'Формат входных данных' });
    const outputFormat = textareaEl({ value: draft.outputFormat, rows: 2, placeholder: 'Формат результата' });
    const constraints = textareaEl({ value: draft.constraints, rows: 2, placeholder: 'Ограничения' });
    const examples = textareaEl({ value: draft.examples, rows: 3, placeholder: 'Примеры' });
    descGrid.append(
      fieldWrap('Описание', description),
      fieldWrap('Формальная постановка', formal),
      fieldWrap('Входные данные', inputFormat),
      fieldWrap('Выходные данные', outputFormat),
      fieldWrap('Ограничения', constraints),
      fieldWrap('Примеры', examples),
    );
    content.appendChild(formSection('Условие', descGrid));

    // ---------- Метод ----------
    const methodGrid = el('div', { className: 'teacher-form-grid' });
    const signatureInput = inputEl({ value: draft.methodSignature, placeholder: 'public static int Solve(int[] array)' });
    const methodNameInput = inputEl({ value: draft.methodName, placeholder: 'Solve' });
    methodNameInput.id = 'problem-method-name';
    const returnTypeInput = inputEl({ value: draft.returnType, placeholder: 'int / void / int[]' });
    returnTypeInput.id = 'problem-return-type';
    const starterCodeInput = textareaEl({
      value: draft.starterCode,
      rows: 7,
      className: 'input textarea teacher-mono',
    });
    methodGrid.append(
      fieldWrap('Сигнатура метода', signatureInput),
      fieldWrap('Имя метода', methodNameInput),
      fieldWrap('Возвращаемый тип', returnTypeInput),
      fieldWrap('Заготовка кода', starterCodeInput, 'Код, который увидит студент.'),
    );
    content.appendChild(formSection('Метод', methodGrid));

    const paramsHost = el('div', { className: 'teacher-rows' });
    const addParam = (name = '', type = 'int[]'): void => {
      const row = el('div', { className: 'teacher-row-item', 'data-param-row': '' });
      const nameInput = inputEl({ value: name, placeholder: 'array', className: 'input param-name' });
      const typeInput = inputEl({ value: type, placeholder: 'int[]', className: 'input param-type' });
      nameInput.style.flex = '0 0 34%';
      typeInput.style.flex = '1';
      const remove = el('button', { className: 'btn btn--ghost btn--icon', text: '✕', title: 'Удалить параметр', 'aria-label': 'Удалить параметр' });
      remove.addEventListener('click', () => row.remove());
      row.append(nameInput, typeInput, remove);
      paramsHost.appendChild(row);
    };
    for (const param of draft.parameters) addParam(param.name, param.type);
    const addParamBtn = el('button', { className: 'btn btn--ghost btn--sm', text: '＋ Добавить параметр', 'data-testid': 'param-add' });
    addParamBtn.addEventListener('click', () => addParam());
    const paramsBody = el('div');
    const paramsHint = el('div', { className: 'field__hint mb-2', text: 'Параметры метода в порядке объявления. Например: array (int[]), target (int).' });
    paramsBody.append(paramsHint, paramsHost, addParamBtn);
    content.appendChild(formSection('Параметры метода', paramsBody));

    // ---------- Подсказки ----------
    const hintsHost = el('div', { className: 'teacher-rows' });
    const addHint = (value = ''): void => {
      const row = el('div', { className: 'teacher-row-item', 'data-hint-row': '' });
      const ta = textareaEl({ value, rows: 2, className: 'input textarea hint-text' });
      ta.style.flex = '1';
      const remove = el('button', { className: 'btn btn--ghost btn--icon', text: '✕', title: 'Удалить подсказку', 'aria-label': 'Удалить подсказку' });
      remove.addEventListener('click', () => row.remove());
      row.append(ta, remove);
      hintsHost.appendChild(row);
    };
    for (const hint of draft.hints) addHint(hint);
    const addHintBtn = el('button', { className: 'btn btn--ghost btn--sm', text: '＋ Добавить подсказку', 'data-testid': 'hint-add' });
    addHintBtn.addEventListener('click', () => addHint());
    const hintsBody = el('div');
    hintsBody.append(hintsHost, addHintBtn);
    content.appendChild(formSection('Подсказки', hintsBody));

    // ---------- Визуализация и эталон ----------
    const vizGrid = el('div', { className: 'teacher-form-grid' });
    const visualization = textareaEl({ value: draft.visualization || '{}', rows: 3, className: 'input textarea teacher-mono' });
    visualization.id = 'problem-visualization';
    const reference = textareaEl({ value: draft.referenceSolution, rows: 8, className: 'input textarea teacher-mono' });
    reference.id = 'problem-reference';
    vizGrid.append(
      fieldWrap('Настройки визуализации (JSON)', visualization, 'Например: {"mode":"bars","arrayParam":"array"}'),
      fieldWrap('Эталонное решение', reference, 'Не передаётся студентам; используется для проверки и эталонов.'),
    );
    content.appendChild(formSection('Визуализация и эталон', vizGrid));

    // ---------- Тесты ----------
    const testsHost = el('div', { className: 'teacher-rows' });
    const addTest = (test?: TestCaseEditorView): void => {
      const number = testsHost.querySelectorAll('[data-test-row]').length + 1;
      const card = el('div', { className: 'teacher-test-card', 'data-test-row': '' });
      const head = el('div', { className: 'teacher-test-card__head' });
      head.appendChild(el('span', { className: 'teacher-test-card__num', text: `Тест ${number}` }));
      const nameInput = inputEl({
        value: test?.name ?? `Тест ${number}`,
        placeholder: 'Название теста',
        className: 'input test-name',
      });
      nameInput.style.flex = '1 1 200px';
      const categoryInput = inputEl({ value: test?.category ?? 'Normal', placeholder: 'Normal', className: 'input test-category' });
      categoryInput.style.flex = '0 0 110px';
      const publicCb = checkboxEl('Открытый', test?.isPublic ?? false);
      publicCb.input.classList.add('test-public');
      const largeCb = checkboxEl('Крупный', test?.isLarge ?? false);
      largeCb.input.classList.add('test-large');
      const remove = el('button', { className: 'btn btn--ghost btn--icon', text: '✕', title: 'Удалить тест', 'aria-label': 'Удалить тест', 'data-testid': 'test-remove' });
      remove.addEventListener('click', () => card.remove());
      head.append(nameInput, categoryInput, publicCb.wrap, largeCb.wrap, remove);

      const grid = el('div', { className: 'teacher-test-grid' });
      const inputJson = textareaEl({
        value: test?.inputJson ?? '[]',
        rows: 3,
        className: 'input textarea teacher-mono test-input',
      });
      const expectedJson = textareaEl({
        value: test?.expectedJson ?? 'null',
        rows: 3,
        className: 'input textarea teacher-mono test-expected',
      });
      grid.append(
        fieldWrap('inputJson — аргументы метода', inputJson),
        fieldWrap('expectedJson — ожидаемый результат', expectedJson),
      );
      card.append(head, grid);
      testsHost.appendChild(card);
    };
    for (const test of draft.tests) addTest(test);
    if (!draft.tests.length) addTest();
    const addTestBtn = el('button', { className: 'btn btn--ghost btn--sm', text: '＋ Добавить тест', 'data-testid': 'test-add' });
    addTestBtn.addEventListener('click', () => addTest());
    const testsBody = el('div');
    testsBody.append(
      el('div', { className: 'field__hint mb-2', text: 'Хотя бы один тест обязателен. inputJson — JSON-массив аргументов, expectedJson — ожидаемое возвращаемое значение (или итоговый массив для void).' }),
      testsHost,
      addTestBtn,
    );
    content.appendChild(formSection(`Тесты (${draft.tests.length})`, testsBody));

    let saving = false;
    const showError = (message: string): void => {
      errorBox.textContent = message;
      errorBox.hidden = false;
      content.scrollIntoView({ block: 'start' });
      toast(message, 'warning');
    };

    function collect(): TaskSeedPayload | string {
      const slug = slugInput.value.trim();
      if (!slug) return 'Укажите slug задания.';
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(slug)) {
        return 'Slug может содержать только латинские буквы, цифры, дефис и подчёркивание (до 100 символов).';
      }
      const title = titleInput.value.trim();
      if (!title) return 'Укажите название задания.';
      const methodName = methodNameInput.value.trim();
      if (!methodName) return 'Укажите имя метода (methodName).';
      const returnType = returnTypeInput.value.trim();
      if (!returnType) return 'Укажите возвращаемый тип (returnType).';

      const parameters: { name: string; type: string }[] = [];
      for (const row of Array.from(paramsHost.querySelectorAll<HTMLElement>('[data-param-row]'))) {
        const name = row.querySelector<HTMLInputElement>('.param-name')?.value.trim() ?? '';
        const type = row.querySelector<HTMLInputElement>('.param-type')?.value.trim() ?? '';
        if (!name && !type) continue;
        if (!name || !type) return 'У каждого параметра метода должны быть заданы имя и тип.';
        parameters.push({ name, type });
      }

      const hints = Array.from(hintsHost.querySelectorAll<HTMLElement>('[data-hint-row]'))
        .map((row) => row.querySelector<HTMLTextAreaElement>('.hint-text')?.value.trim() ?? '')
        .filter(Boolean);

      const visualizationValue = visualization.value.trim() || '{}';
      try {
        JSON.parse(visualizationValue);
      } catch {
        return 'Настройки визуализации должны быть корректным JSON (например, {"mode":"cells","arrayParam":"array"}).';
      }

      const tests: TestCaseSeedPayload[] = [];
      const testRows = Array.from(testsHost.querySelectorAll<HTMLElement>('[data-test-row]'));
      if (!testRows.length) return 'Добавьте хотя бы один тест.';
      for (let i = 0; i < testRows.length; i++) {
        const row = testRows[i];
        const inputJson = row.querySelector<HTMLTextAreaElement>('.test-input')?.value.trim() ?? '';
        const expectedJson = row.querySelector<HTMLTextAreaElement>('.test-expected')?.value.trim() ?? '';
        try {
          JSON.parse(inputJson);
        } catch {
          return `Тест №${i + 1}: inputJson — некорректный JSON.`;
        }
        try {
          JSON.parse(expectedJson);
        } catch {
          return `Тест №${i + 1}: expectedJson — некорректный JSON.`;
        }
        tests.push({
          name: (row.querySelector<HTMLInputElement>('.test-name')?.value.trim() || `Тест ${i + 1}`),
          isPublic: row.querySelector<HTMLInputElement>('.test-public')?.checked ?? false,
          category: row.querySelector<HTMLInputElement>('.test-category')?.value.trim() || 'Normal',
          inputJson,
          expectedJson,
          isLarge: row.querySelector<HTMLInputElement>('.test-large')?.checked ?? false,
        });
      }

      const order = parseInt(orderInput.value, 10);
      return {
        slug,
        order: Number.isFinite(order) ? order : 0,
        title,
        level: levelSelect.value as ProblemLevel,
        category: categorySelect.value as ProblemCategory,
        description: description.value,
        formalStatement: formal.value,
        inputFormat: inputFormat.value,
        outputFormat: outputFormat.value,
        constraints: constraints.value,
        examples: examples.value,
        methodSignature: signatureInput.value,
        methodName,
        returnType,
        parameters,
        starterCode: starterCodeInput.value,
        complexity: complexityInput.value.trim() || null,
        hints,
        visualization: visualizationValue,
        referenceSolution: reference.value,
        tests,
      };
    }

    async function save(close: () => void): Promise<void> {
      if (saving) return;
      const payload = collect();
      if (typeof payload === 'string') {
        showError(payload);
        return;
      }
      saving = true;
      try {
        if (isNew) {
          await teacherApi.createProblem(payload);
        } else {
          await teacherApi.updateProblem(draft.slug, payload);
        }
        ctx.invalidateProblems();
        toast(isNew ? 'Задание создано.' : 'Задание сохранено.', 'success');
        close();
        await load(true);
      } catch (err) {
        toastFromError(err);
        showError(err instanceof Error ? err.message : 'Не удалось сохранить задание.');
      } finally {
        saving = false;
      }
    }

    openModal({
      title: isNew ? 'Новое задание' : `Редактирование: ${draft.title}`,
      content,
      size: 'xl',
      actions: [
        { label: 'Отмена', kind: 'ghost', onClick: (close) => close() },
        { label: isNew ? 'Создать задание' : 'Сохранить', kind: 'primary', onClick: (close) => void save(close) },
      ],
    });
  }

  return {
    mount(target: HTMLElement): void {
      host = target;
      mounted = true;
      const section = el('div', { className: 'teacher-section' });

      searchInput = inputEl({ placeholder: 'Поиск: название, slug, категория…', className: 'input' });
      searchInput.id = 'problem-search';
      searchInput.addEventListener('input', () => {
        search = searchInput.value;
        render();
      });
      const searchWrap = el('div', { className: 'teacher-search' });
      searchWrap.appendChild(el('span', { className: 'teacher-search__icon', text: '🔎' }));
      searchWrap.appendChild(searchInput);

      filterSelect = selectEl(
        [
          { value: 'all', label: 'Все задания' },
          { value: 'active', label: 'Только активные' },
          { value: 'archived', label: 'Только архив' },
        ],
        'all',
        'select teacher-select--compact',
      );
      filterSelect.id = 'problem-filter';
      filterSelect.addEventListener('change', () => {
        filter = filterSelect.value as ArchiveFilter;
        render();
      });

      const createBtn = el('button', { className: 'btn btn--primary', text: '＋ Создать задание', 'data-testid': 'problem-create' });
      createBtn.addEventListener('click', () => openEditor(null));

      section.appendChild(
        sectionHead({
          title: 'Задания',
          subtitle: 'Полный каталог: условия, тесты, эталонные решения, архивирование.',
          icon: '🧩',
          actions: [searchWrap, filterSelect, createBtn],
        }),
      );

      metaLabel = el('div', { className: 'teacher-list-meta' });
      section.appendChild(metaLabel);

      listHost = el('div');
      listHost.appendChild(loadingState('Загрузка заданий…'));
      section.appendChild(listHost);

      host.replaceChildren(section);
      void load(true);
    },
    unmount(): void {
      mounted = false;
      host = null;
    },
  };
}

function emptyProblem(): ProblemEditorView {
  return {
    id: 0,
    slug: '',
    order: 0,
    title: '',
    level: 'Beginner',
    levelDisplay: '',
    category: 'Search',
    categoryDisplay: '',
    description: '',
    formalStatement: '',
    inputFormat: '',
    outputFormat: '',
    constraints: '',
    examples: '',
    methodSignature: 'public static int Solve(int[] array)',
    methodName: 'Solve',
    returnType: 'int',
    parameters: [{ name: 'array', type: 'int[]' }],
    starterCode: 'public static int Solve(int[] array)\n{\n    // TODO: реализуйте решение\n    return -1;\n}',
    complexity: null,
    hints: [],
    visualization: '{"mode":"cells","arrayParam":"array"}',
    referenceSolution: '',
    archived: false,
    tests: [
      {
        id: 0,
        name: 'Тест 1',
        isPublic: true,
        category: 'Normal',
        inputJson: '[[1,2,3]]',
        expectedJson: '0',
        isLarge: false,
      },
    ],
  };
}
