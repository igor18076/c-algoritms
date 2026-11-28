// Плеер визуализации: авто-плей, пауза, шаг, перемотка, шкала времени, скорость,
// журнал текущей операции и переход к произвольному кадру.
import { el } from '../../core/utils';
import { renderViz } from './renderer';
import type { Frame, TraceModel } from './traceModel';

export interface PlayerOptions {
  host: HTMLElement;
  renderHost: HTMLElement;
  mode: 'bars' | 'cells';
  onFrame: (frame: Frame | null) => void;
  onPlayingChange?: (playing: boolean) => void;
  /**
   * Ограничитель перехода к следующему кадру (режим «Предскажи следующий шаг»):
   * возвращает false, чтобы остановить воспроизведение перед кадром `to`.
   */
  canAdvance?: (from: number, to: number) => boolean;
}

const SPEEDS = [
  { value: 0.5, label: '0.5× (медленно)' },
  { value: 1, label: '1×' },
  { value: 2, label: '2×' },
  { value: 4, label: '4× (быстро)' },
];

export class Player {
  private opts: PlayerOptions;
  private model: TraceModel | null = null;
  private current = 0;
  private playing = false;
  private speed = 1;
  private timer: ReturnType<typeof setInterval> | null = null;

  private root!: HTMLElement;
  private slider!: HTMLInputElement;
  private counter!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private stepBackBtn!: HTMLButtonElement;
  private stepFwdBtn!: HTMLButtonElement;
  private toStartBtn!: HTMLButtonElement;
  private toEndBtn!: HTMLButtonElement;
  private speedSelect!: HTMLSelectElement;
  private lineLabel!: HTMLElement;
  private eventBadge!: HTMLElement;
  private descLabel!: HTMLElement;
  private noticeEl!: HTMLElement;

  constructor(opts: PlayerOptions) {
    this.opts = opts;
    this.build();
  }

  private build(): void {
    const host = this.opts.host;
    const player = el('div', { className: 'player' });
    player.tabIndex = 0;
    player.setAttribute('aria-label', 'Плеер визуализации');
    this.root = player;

    const row1 = el('div', { className: 'player__row' });
    const controls = el('div', { className: 'player__controls' });

    this.toStartBtn = playerBtn('⏮', 'В начало (Home)');
    this.stepBackBtn = playerBtn('←', 'Шаг назад (←)');
    this.playBtn = playerBtn('▶', 'Воспроизвести (Пробел)', 'player__btn--primary');
    this.stepFwdBtn = playerBtn('→', 'Шаг вперёд (→)');
    this.toEndBtn = playerBtn('⏭', 'В конец (End)');

    this.toStartBtn.addEventListener('click', () => this.toStart());
    this.stepBackBtn.addEventListener('click', () => this.stepBack());
    this.playBtn.addEventListener('click', () => this.togglePlay());
    this.stepFwdBtn.addEventListener('click', () => this.stepForward());
    this.toEndBtn.addEventListener('click', () => this.toEnd());

    controls.append(this.toStartBtn, this.stepBackBtn, this.playBtn, this.stepFwdBtn, this.toEndBtn);
    row1.appendChild(controls);

    this.slider = el('input', {
      className: 'player__slider',
      type: 'range',
      min: '0',
      max: '0',
      value: '0',
      'aria-label': 'Перемотка по шагам выполнения',
      title: 'Перемотка по шагам выполнения',
    });
    this.slider.addEventListener('input', () => {
      if (this.model) {
        this.pause();
        this.current = parseInt(this.slider.value, 10);
        this.emit();
      }
    });
    row1.appendChild(this.slider);

    this.counter = el('span', { className: 'player__counter', text: '0 / 0', title: 'Текущий шаг / всего шагов' });
    row1.appendChild(this.counter);
    player.appendChild(row1);

    const row2 = el('div', { className: 'player__row player__row--meta' });
    this.speedSelect = el('select', { className: 'select player__speed', 'aria-label': 'Скорость воспроизведения', title: 'Скорость воспроизведения' });
    for (const s of SPEEDS) {
      this.speedSelect.appendChild(el('option', { value: String(s.value), text: s.label }));
    }
    this.speedSelect.value = '1';
    this.speedSelect.addEventListener('change', () => {
      this.speed = parseFloat(this.speedSelect.value);
      if (this.playing) this.restartTimer();
    });
    row2.appendChild(this.speedSelect);

    this.lineLabel = el('span', { className: 'player__line', text: 'Строка: —', title: 'Текущая строка кода' });
    row2.appendChild(this.lineLabel);

    this.eventBadge = el('span', { className: 'badge player__event', text: '—' });
    row2.appendChild(this.eventBadge);

    this.noticeEl = el('span', { className: 'player__notice' });
    this.noticeEl.hidden = true;
    row2.appendChild(this.noticeEl);

    row2.appendChild(el('span', { className: 'grow' }));
    this.descLabel = el('span', { className: 'player__desc', text: 'Журнал: нет данных', title: 'Описание текущей операции' });
    row2.appendChild(this.descLabel);
    player.appendChild(row2);

    // Клавиатурные сокращения работают, когда фокус внутри плеера.
    player.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.stepBack();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.stepForward();
      } else if (e.key === 'Home') {
        e.preventDefault();
        this.toStart();
      } else if (e.key === 'End') {
        e.preventDefault();
        this.toEnd();
      } else if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        this.togglePlay();
      }
    });

    host.appendChild(player);
  }

  loadModel(model: TraceModel): void {
    this.stopTimer();
    this.model = model;
    this.current = 0;
    this.playing = false;
    const max = Math.max(0, model.frames.length - 1);
    this.slider.max = String(max);
    this.slider.value = '0';
    this.setNotice(model.truncated ? `Трасса сокращена: показаны первые ${model.frames.length} кадров из ${model.eventCount} событий.` : null);
    this.updatePlayIcon();
    this.emit();
  }

  clear(): void {
    this.stopTimer();
    this.model = null;
    this.current = 0;
    this.slider.max = '0';
    this.slider.value = '0';
    this.setNotice(null);
    this.emit();
  }

  /** Перерисовать текущий кадр (например, после изменения размера контейнера). */
  refresh(): void {
    const frame = this.model?.frames[this.current] ?? null;
    renderViz(this.opts.renderHost, frame, this.opts.mode);
    this.opts.onFrame(frame);
  }

  get currentFrame(): Frame | null {
    return this.model?.frames[this.current] ?? null;
  }

  get totalFrames(): number {
    return this.model?.frames.length ?? 0;
  }

  /** Последние кадры журнала (для вкладки «Трассировка»). */
  getRecentFrames(count = 8): Frame[] {
    if (!this.model) return [];
    const start = Math.max(0, this.current - count + 1);
    return this.model.frames.slice(start, this.current + 1);
  }

  /** Перейти к произвольному кадру (из дерева вызовов). */
  goTo(index: number): void {
    if (!this.model) return;
    this.pause();
    this.current = Math.max(0, Math.min(this.model.frames.length - 1, index));
    this.emit();
  }

  dispose(): void {
    this.stopTimer();
  }

  setNotice(text: string | null): void {
    if (!this.noticeEl) return;
    this.noticeEl.hidden = !text;
    this.noticeEl.textContent = text ?? '';
  }

  private emit(): void {
    const frame = this.model?.frames[this.current] ?? null;
    if (this.model) {
      this.slider.value = String(this.current);
      this.counter.textContent = `${this.current + 1} / ${this.model.frames.length}`;
    } else {
      this.counter.textContent = '0 / 0';
    }
    if (frame) {
      this.lineLabel.textContent = `Строка: ${frame.line || '—'}`;
      this.eventBadge.textContent = frame.eventLabel;
      this.eventBadge.dataset.event = frame.eventLabel;
      this.descLabel.textContent = `Журнал: ${frame.description}`;
      this.descLabel.title = frame.description;
    } else {
      this.lineLabel.textContent = 'Строка: —';
      this.eventBadge.textContent = '—';
      this.eventBadge.dataset.event = '';
      this.descLabel.textContent = 'Журнал: нет данных';
      this.descLabel.title = 'Журнал текущей операции';
    }
    this.updateButtons();
    renderViz(this.opts.renderHost, frame, this.opts.mode);
    this.opts.onFrame(frame);
  }

  private updateButtons(): void {
    const max = this.model ? this.model.frames.length - 1 : 0;
    this.stepBackBtn.disabled = this.current <= 0;
    this.toStartBtn.disabled = this.current <= 0;
    this.stepFwdBtn.disabled = this.current >= max;
    this.toEndBtn.disabled = this.current >= max;
    this.playBtn.disabled = !this.model || this.model.frames.length <= 1;
    if (this.playBtn.disabled) this.playBtn.title = 'Нет данных для воспроизведения';
    else this.updatePlayIcon();
  }

  private updatePlayIcon(): void {
    this.playBtn.textContent = this.playing ? '⏸' : '▶';
    this.playBtn.title = this.playing ? 'Пауза (Пробел)' : 'Воспроизвести (Пробел)';
    this.playBtn.setAttribute('aria-label', this.playing ? 'Пауза' : 'Воспроизвести');
  }

  togglePlay(): void {
    if (!this.model || this.model.frames.length <= 1) return;
    if (this.playing) {
      this.pause();
    } else {
      // Если на последнем кадре — начать сначала.
      if (this.current >= this.model.frames.length - 1) this.current = 0;
      this.playing = true;
      this.updatePlayIcon();
      this.opts.onPlayingChange?.(true);
      this.restartTimer();
    }
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.stopTimer();
    this.updatePlayIcon();
    this.opts.onPlayingChange?.(false);
  }

  private restartTimer(): void {
    this.stopTimer();
    const delay = Math.max(35, Math.round(650 / this.speed));
    this.timer = setInterval(() => this.tick(), delay);
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    if (!this.model || !this.playing) return;
    if (this.current >= this.model.frames.length - 1) {
      this.pause();
      return;
    }
    if (!this.canAdvanceTo(this.current + 1)) {
      this.pause();
      return;
    }
    this.current++;
    this.emit();
  }

  /**
   * Проверяет разрешение на переход к кадру `next`. Используется режимом
   * предсказаний: он возвращает false, чтобы остановиться перед вопросом.
   */
  private canAdvanceTo(next: number): boolean {
    const guard = this.opts.canAdvance;
    if (!guard) return true;
    if (next <= this.current) return true;
    return guard(this.current, next);
  }

  stepForward(): void {
    if (!this.model) return;
    this.pause();
    if (this.current < this.model.frames.length - 1 && this.canAdvanceTo(this.current + 1)) {
      this.current++;
      this.emit();
    }
  }

  stepBack(): void {
    if (!this.model) return;
    this.pause();
    if (this.current > 0) {
      this.current--;
      this.emit();
    }
  }

  toStart(): void {
    if (!this.model) return;
    this.pause();
    this.current = 0;
    this.emit();
  }

  toEnd(): void {
    if (!this.model) return;
    this.pause();
    this.current = this.model.frames.length - 1;
    this.emit();
  }

  setPlayingCallback(cb: (playing: boolean) => void): void {
    this.opts.onPlayingChange = cb;
  }

  focus(): void {
    this.root.focus();
  }
}

function playerBtn(text: string, title: string, extraClass = ''): HTMLButtonElement {
  return el('button', {
    className: `player__btn ${extraClass}`.trim(),
    'aria-label': title,
    title,
    text,
    type: 'button',
  });
}
