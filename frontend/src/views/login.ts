// Экран входа: выбор роли, вход студента (код группы + ФИО) или преподавателя (логин/пароль).
import { api } from '../api/api';
import type { Role } from '../api/types';
import { navigate } from '../core/router';
import { setSession } from '../core/session';
import { toast } from '../core/toast';
import { el, clear } from '../core/utils';

type Mode = 'student' | 'teacher';

export async function renderLogin(root: HTMLElement): Promise<void> {
  // Если уже авторизованы — сразу в нужный раздел.
  try {
    const me = await api.me();
    if (me.role) {
      setSession(me);
      navigate(me.role === 'Teacher' ? '/teacher' : '/student');
      return;
    }
  } catch {
    /* сервер недоступен — показываем экран входа */
  }

  let mode: Mode = 'student';
  let loading = false;

  const wrap = el('div', { className: 'login' });
  const card = el('div', { className: 'login__card' });

  const brand = el('div', { className: 'login__brand' });
  brand.appendChild(el('div', { className: 'login__logo', text: 'A' }));
  brand.appendChild(el('div', { className: 'login__title', text: 'AlgoLab' }));
  card.appendChild(brand);
  card.appendChild(el('p', { className: 'login__subtitle', text: 'Практика алгоритмов на C# — решайте, проверяйте и визуализируйте выполнение кода.' }));

  // Переключатель роли
  const roleSwitch = el('div', { className: 'role-switch' });
  const studentCard = roleCard('🎓', 'Студент', 'Код группы и ФИО', () => {
    mode = 'student';
    renderForm();
  });
  const teacherCard = roleCard('🧑‍🏫', 'Преподаватель', 'Логин и пароль', () => {
    mode = 'teacher';
    renderForm();
  });
  roleSwitch.appendChild(studentCard);
  roleSwitch.appendChild(teacherCard);
  card.appendChild(roleSwitch);

  const formHost = el('div');
  card.appendChild(formHost);

  wrap.appendChild(card);
  root.appendChild(wrap);

  function renderForm(): void {
    clear(formHost);
    studentCard.classList.toggle('role-card--active', mode === 'student');
    teacherCard.classList.toggle('role-card--active', mode === 'teacher');

    if (mode === 'student') {
      const join = field('Код группы', 'text', 'joinCode', 'Например, ABC123', 'input', 'Код выдаёт преподаватель');
      const name = field('ФИО', 'text', 'fullName', 'Иванов Иван', 'input', 'Укажите имя и фамилию как в списке группы');
      formHost.appendChild(join.wrap);
      formHost.appendChild(name.wrap);
      const btn = submitBtn('Войти как студент', async () => {
        const joinCode = join.input.value.trim();
        const fullName = name.input.value.trim();
        if (!joinCode) return toast('Введите код группы.', 'warning');
        if (!fullName) return toast('Введите ФИО.', 'warning');
        await doLogin(() => api.loginStudent(joinCode, fullName));
      });
      formHost.appendChild(btn);
      bindEnter(formHost, btn);
    } else {
      const username = field('Логин', 'text', 'username', 'teacher', 'input');
      const password = field('Пароль', 'password', 'password', '••••••••', 'input');
      formHost.appendChild(username.wrap);
      formHost.appendChild(password.wrap);
      const btn = submitBtn('Войти как преподаватель', async () => {
        const u = username.input.value.trim();
        const p = password.input.value;
        if (!u || !p) return toast('Введите логин и пароль.', 'warning');
        await doLogin(() => api.loginTeacher(u, p));
      });
      formHost.appendChild(btn);
      bindEnter(formHost, btn);
    }
  }

  function field(
    label: string,
    type: string,
    name: string,
    placeholder: string,
    cls: string,
    hint?: string,
  ): { wrap: HTMLElement; input: HTMLInputElement } {
    const wrap = el('div', { className: 'field' });
    wrap.appendChild(el('label', { className: 'field__label', text: label, for: `login-${name}` }));
    const input = el('input', {
      className: cls,
      type,
      id: `login-${name}`,
      name,
      placeholder,
      autocomplete: type === 'password' ? 'current-password' : 'off',
      'aria-label': label,
    });
    wrap.appendChild(input);
    if (hint) wrap.appendChild(el('div', { className: 'field__hint', text: hint }));
    return { wrap, input };
  }

  function bindEnter(host: HTMLElement, btn: HTMLButtonElement): void {
    host.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') {
        e.preventDefault();
        btn.click();
      }
    });
  }

  function submitBtn(label: string, handler: () => Promise<void>): HTMLButtonElement {
    const btn = el('button', { className: 'btn btn--primary btn--block btn--lg', text: label, type: 'submit' });
    btn.addEventListener('click', () => void handler());
    return btn;
  }

  async function doLogin(fn: () => Promise<import('../api/types').LoginResponse>): Promise<void> {
    if (loading) return;
    loading = true;
    setLoading(true);
    try {
      const res = await fn();
      if (res.success && res.role) {
        setSession({ role: res.role, fullName: res.fullName ?? '', groupName: res.groupName ?? '' });
        toast(`Добро пожаловать, ${res.fullName ?? ''}!`, 'success');
        navigate(res.role === 'Teacher' ? '/teacher' : '/student');
      } else {
        toast(res.error ?? 'Не удалось войти.', 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Не удалось войти.', 'error');
    } finally {
      loading = false;
      setLoading(false);
    }
  }

  function setLoading(on: boolean): void {
    formHost.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.disabled = on;
      if (on) {
        b.dataset.originalLabel = b.textContent ?? '';
        b.textContent = 'Вход…';
      } else if (b.dataset.originalLabel) {
        b.textContent = b.dataset.originalLabel;
      }
    });
  }

  renderForm();
}

function roleCard(icon: string, label: string, desc: string, onClick: () => void): HTMLElement {
  const c = el('div', { className: 'role-card', tabindex: '0', role: 'button' });
  c.appendChild(el('div', { className: 'role-card__icon', text: icon }));
  c.appendChild(el('div', { className: 'role-card__label', text: label }));
  c.appendChild(el('div', { className: 'role-card__desc', text: desc }));
  c.addEventListener('click', onClick);
  c.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick();
    }
  });
  return c;
}
