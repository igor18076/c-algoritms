// Раздел «Группы»: список учебных групп, создание, смена кода входа.
import { teacherApi, type GroupView } from '../api/teacher';
import { confirmModal, openModal } from '../core/modal';
import { toast, toastFromError } from '../core/toast';
import { el } from '../core/utils';
import type { TeacherContext, TeacherSection } from './teacher-ui';
import {
  copyText,
  countLabel,
  emptyState,
  errorState,
  fieldWrap,
  formatUtcDateTime,
  inputEl,
  loadingState,
  sectionHead,
  setBusy,
} from './teacher-ui';

export function createGroupsSection(ctx: TeacherContext): TeacherSection {
  let mounted = false;
  let host: HTMLElement | null = null;
  let groups: GroupView[] = [];
  let listHost: HTMLElement;
  let metaLabel: HTMLElement;
  let highlightId: number | null = null;

  async function load(force = false): Promise<void> {
    if (!mounted) return;
    if (!groups.length) listHost.replaceChildren(loadingState('Загрузка групп…'));
    try {
      groups = await ctx.loadGroups(force);
      if (!mounted) return;
      render();
    } catch (err) {
      if (!mounted) return;
      listHost.replaceChildren(
        errorState(err instanceof Error ? err.message : 'Ошибка загрузки групп.', () => void load(true)),
      );
    }
  }

  function render(): void {
    listHost.replaceChildren();
    metaLabel.textContent = countLabel(groups.length, 'группа', 'группы', 'групп');
    if (!groups.length) {
      listHost.appendChild(
        emptyState('👥', 'Групп пока нет', 'Создайте группу — студенты смогут войти по её коду.'),
      );
      return;
    }

    const panel = el('div', { className: 'teacher-panel' });
    const scroll = el('div', { className: 'teacher-table-wrap' });
    const table = el('table', { className: 'teacher-table teacher-groups-table' });
    const thead = el('thead');
    const headRow = el('tr');
    for (const title of ['Группа', 'Код входа', 'Студентов', 'Создана', 'Действия']) {
      headRow.appendChild(el('th', { text: title }));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = el('tbody');
    for (const group of groups) {
      const tr = el('tr', { 'data-testid': 'group-row', 'data-group': group.name });
      if (highlightId === group.id) {
        tr.classList.add('teacher-row--highlight');
        requestAnimationFrame(() => tr.scrollIntoView({ block: 'nearest' }));
        highlightId = null;
      }

      const nameTd = el('td');
      nameTd.appendChild(el('div', { className: 'teacher-group-name', text: group.name }));
      nameTd.appendChild(el('div', { className: 'teacher-problem-title__slug', text: `ID ${group.id}` }));
      tr.appendChild(nameTd);

      const codeTd = el('td');
      const codeChip = el('div', { className: 'teacher-join-code' });
      codeChip.appendChild(el('span', { className: 'teacher-join-code__value', text: group.joinCode }));
      const copyBtn = el('button', {
        className: 'btn btn--ghost btn--sm',
        text: '⧉',
        title: 'Скопировать код',
        'aria-label': 'Скопировать код',
        'data-testid': 'group-copy',
      });
      copyBtn.addEventListener('click', async () => {
        const ok = await copyText(group.joinCode);
        toast(ok ? 'Код группы скопирован.' : 'Не удалось скопировать код.', ok ? 'success' : 'error');
      });
      codeChip.appendChild(copyBtn);
      codeTd.appendChild(codeChip);
      tr.appendChild(codeTd);

      const studentsTd = el('td', { className: 'teacher-cell--center' });
      studentsTd.appendChild(el('span', { className: 'badge', text: String(group.studentCount) }));
      tr.appendChild(studentsTd);

      const createdTd = el('td', { className: 'teacher-muted-cell', text: formatUtcDateTime(group.createdAt) });
      tr.appendChild(createdTd);

      const actionsTd = el('td', { className: 'teacher-row-actions' });
      const rotateBtn = el('button', {
        className: 'btn btn--ghost btn--sm',
        text: '🔄 Сменить код',
        title: 'Сгенерировать новый код входа',
        'data-testid': 'group-rotate',
      });
      rotateBtn.addEventListener('click', () => void rotateCode(group, rotateBtn));
      actionsTd.appendChild(rotateBtn);
      tr.appendChild(actionsTd);

      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    panel.appendChild(scroll);
    listHost.appendChild(panel);
  }

  async function rotateCode(group: GroupView, button: HTMLButtonElement): Promise<void> {
    const ok = await confirmModal(
      'Сменить код входа?',
      `Старый код группы «${group.name}» перестанет действовать. Студентам нужно будет сообщить новый код.`,
      'Сменить код',
      'danger',
    );
    if (!ok) return;
    setBusy(button, true, 'Меняем…');
    try {
      const res = await teacherApi.rotateCode(group.id);
      ctx.invalidateGroups();
      toast(`Новый код группы «${res.name}»: ${res.joinCode}`, 'success', 6000);
      highlightId = group.id;
      await load(true);
    } catch (err) {
      toastFromError(err);
      setBusy(button, false);
    }
  }

  function openCreateModal(): void {
    const content = el('div');
    const nameInput = inputEl({ placeholder: 'Например, ИС-21 или Группа 2', value: '' });
    nameInput.id = 'group-name';
    content.appendChild(fieldWrap('Название группы', nameInput, 'Код входа генерируется автоматически.'));
    const errorBox = el('div', { className: 'teacher-form-error', role: 'alert' });
    errorBox.hidden = true;
    content.appendChild(errorBox);

    let saving = false;
    const save = async (close: () => void): Promise<void> => {
      if (saving) return;
      const name = nameInput.value.trim();
      if (!name) {
        errorBox.textContent = 'Укажите название группы.';
        errorBox.hidden = false;
        nameInput.focus();
        return;
      }
      saving = true;
      try {
        const created = await teacherApi.createGroup(name);
        ctx.invalidateGroups();
        highlightId = created.id;
        toast(`Группа «${created.name}» создана. Код входа: ${created.joinCode}`, 'success', 6000);
        close();
        await load(true);
      } catch (err) {
        toastFromError(err);
        errorBox.textContent = err instanceof Error ? err.message : 'Не удалось создать группу.';
        errorBox.hidden = false;
      } finally {
        saving = false;
      }
    };

    openModal({
      title: 'Новая группа',
      content,
      size: 'sm',
      actions: [
        { label: 'Отмена', kind: 'ghost', onClick: (close) => close() },
        { label: 'Создать', kind: 'primary', onClick: (close) => void save(close) },
      ],
    });
    nameInput.focus();
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const btn = document.querySelector<HTMLButtonElement>('.modal__footer .btn--primary');
        btn?.click();
      }
    });
  }

  return {
    mount(target: HTMLElement): void {
      host = target;
      mounted = true;
      const section = el('div', { className: 'teacher-section' });
      const createBtn = el('button', { className: 'btn btn--primary', text: '＋ Создать группу', 'data-testid': 'group-create' });
      createBtn.addEventListener('click', () => openCreateModal());

      section.appendChild(
        sectionHead({
          title: 'Группы',
          subtitle: 'Учебные группы и коды входа студентов.',
          icon: '👥',
          actions: [createBtn],
        }),
      );
      metaLabel = el('div', { className: 'teacher-list-meta' });
      section.appendChild(metaLabel);
      listHost = el('div');
      listHost.appendChild(loadingState('Загрузка групп…'));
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
