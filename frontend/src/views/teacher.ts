// Панель преподавателя: вкладки «Мониторинг», «Задания», «Группы», «Занятия», «Активность».
import { api } from '../api/api';
import { teacherApi, type GroupView, type ProblemEditorView } from '../api/teacher';
import { navigate, setViewCleanup } from '../core/router';
import { setSession } from '../core/session';
import { syncThemeButtons } from '../core/theme';
import { toastFromError } from '../core/toast';
import { buildTopbar } from '../core/topbar';
import { el } from '../core/utils';
import { createActivitySection } from './teacher-activity';
import { openAttemptModal, openSavedCodeModal } from './teacher-attempt';
import { createGroupsSection } from './teacher-groups';
import { createMonitoringSection } from './teacher-monitoring';
import { createProblemsSection } from './teacher-problems';
import { createSessionsSection } from './teacher-sessions';
import type { TeacherContext, TeacherSection } from './teacher-ui';
import { errorState } from './teacher-ui';

type TabId = 'monitoring' | 'problems' | 'groups' | 'sessions' | 'activity';

interface TabDef {
  id: TabId;
  icon: string;
  label: string;
  hint: string;
}

const TABS: TabDef[] = [
  { id: 'monitoring', icon: '📊', label: 'Мониторинг', hint: 'Матрица «студенты × задачи» и решения' },
  { id: 'problems', icon: '🧩', label: 'Задания', hint: 'Каталог, тесты, архивирование' },
  { id: 'groups', icon: '👥', label: 'Группы', hint: 'Учебные группы и коды входа' },
  { id: 'sessions', icon: '🗓️', label: 'Занятия', hint: 'Расписание и набор задач' },
  { id: 'activity', icon: '⚡', label: 'Активность', hint: 'Последние попытки и сохранения' },
];

export async function renderTeacher(root: HTMLElement): Promise<void> {
  let me;
  try {
    me = await api.me();
  } catch {
    navigate('/login');
    return;
  }
  if (me.role !== 'Teacher') {
    navigate(me.role === 'Student' ? '/student' : '/login');
    return;
  }
  setSession(me);

  const app = el('div', { className: 'app teacher' });
  const topbar = buildTopbar({
    title: 'Панель преподавателя',
    subtitle: 'управление обучением',
    onHome: () => navigate('/teacher'),
  });
  app.appendChild(topbar.bar);

  // Кэши общих данных (задания и группы нужны нескольким разделам).
  let problemsPromise: Promise<ProblemEditorView[]> | null = null;
  let groupsPromise: Promise<GroupView[]> | null = null;

  const ctx: TeacherContext = {
    loadProblems(force = false): Promise<ProblemEditorView[]> {
      if (force || !problemsPromise) {
        const request = teacherApi.problems();
        request.catch(() => {
          if (problemsPromise === request) problemsPromise = null;
        });
        problemsPromise = request;
      }
      return problemsPromise;
    },
    loadGroups(force = false): Promise<GroupView[]> {
      if (force || !groupsPromise) {
        const request = teacherApi.groups();
        request.catch(() => {
          if (groupsPromise === request) groupsPromise = null;
        });
        groupsPromise = request;
      }
      return groupsPromise;
    },
    invalidateProblems(): void {
      problemsPromise = null;
    },
    invalidateGroups(): void {
      groupsPromise = null;
    },
    openAttempt(submissionId: number, onChanged?: () => void): void {
      openAttemptModal(submissionId, { onChanged });
    },
    openSavedCode(studentId: number, slug: string): void {
      void openSavedCodeModal(studentId, slug);
    },
  };

  // Навигация по разделам.
  const nav = el('nav', { className: 'teacher__nav', 'aria-label': 'Разделы панели преподавателя' });
  const tabButtons = new Map<TabId, HTMLButtonElement>();
  for (const tab of TABS) {
    const btn = el('button', {
      className: 'teacher-tab',
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      title: tab.hint,
      'data-tab': tab.id,
    });
    btn.appendChild(el('span', { className: 'teacher-tab__icon', text: tab.icon }));
    btn.appendChild(el('span', { className: 'teacher-tab__label', text: tab.label }));
    btn.addEventListener('click', () => void activate(tab.id));
    tabButtons.set(tab.id, btn);
    nav.appendChild(btn);
  }
  app.appendChild(nav);

  const body = el('div', { className: 'teacher__body', 'data-testid': 'teacher-body' });
  app.appendChild(body);
  root.appendChild(app);

  const sections: Partial<Record<TabId, TeacherSection>> = {};
  let current: TeacherSection | null = null;
  let currentTab: TabId | null = null;
  let activationSeq = 0;

  function createSection(tab: TabId): TeacherSection {
    switch (tab) {
      case 'problems':
        return createProblemsSection(ctx);
      case 'groups':
        return createGroupsSection(ctx);
      case 'sessions':
        return createSessionsSection(ctx);
      case 'activity':
        return createActivitySection(ctx);
      case 'monitoring':
      default:
        return createMonitoringSection(ctx);
    }
  }

  function updateTabs(active: TabId): void {
    for (const [id, btn] of tabButtons) {
      const isActive = id === active;
      btn.classList.toggle('teacher-tab--active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      if (isActive) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    }
  }

  async function activate(tab: TabId): Promise<void> {
    if (currentTab === tab && current) return;
    const mySeq = ++activationSeq;
    if (current) {
      try {
        current.unmount();
      } catch {
        /* ignore */
      }
      current = null;
    }
    currentTab = tab;
    updateTabs(tab);
    const host = el('div', { className: 'teacher__section-host' });
    body.replaceChildren(host);
    const section = sections[tab] ?? createSection(tab);
    sections[tab] = section;
    current = section;
    try {
      await section.mount(host);
    } catch (err) {
      if (mySeq === activationSeq) {
        host.replaceChildren(
          errorState(err instanceof Error ? err.message : 'Не удалось открыть раздел.', () => void activate(tab)),
        );
        toastFromError(err);
      }
    }
  }

  syncThemeButtons();
  await activate('monitoring');

  setViewCleanup(() => {
    activationSeq++;
    if (current) {
      try {
        current.unmount();
      } catch {
        /* ignore */
      }
      current = null;
    }
    currentTab = null;
  });
}
