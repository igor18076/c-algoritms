// Плеер визуализации: авто-плей, пауза, шаг, перемотка, шкала времени, скорость.
import { el } from '../../core/utils';
import { renderViz } from './renderer';
import type { Frame, TraceModel } from './traceModel';

export interface PlayerOptions {
  host: HTMLElement;
  renderHost: HTMLElement;
  mode: 'bars' | 'cells';
  onFrame: (frame: Frame | null) => void;
  onPlayingChange?: (playing: boolean) => void;
}

const SPEEDS = [0.5, 1, 2, 4];

export class Player {
  private opts: PlayerOptions;
  private model: TraceModel | null = null;
  private current = 0;
  private playing = false;
  private speed = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private slider!: HTMLInputElement;
  private counter!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private stepBackBtn!: HTMLButtonElement;
  private stepFwdBtn!: HTMLButtonElement;
  private toStartBtn!: HTMLButtonElement;
  private toEndBtn!: HTMLButtonElement;
  private speedSelect!: HTMLSelectElement;
  private lineLabel!: HTMLElement;

  constructor(opts: PlayerOptions) {
    this.opts = opts;
    this.build();
  }

  private build(): void {
    const host = this.opts.host;
    const player = el('div', { className: 'player' });

    const row1 = el('div', { className: 'player__row' });
    const controls = el('div', { className: 'player__controls' });

    this.toStartBtn = playerBtn('⏮', 'В начало');
    this.stepBackBtn = playerBtn('←', 'Шаг назад');
    this.playBtn = playerBtn('▶', 'Воспроизвести', 'player__btn--primary');
    this.stepFwdBtn = playerBtn('→', 'Шаг вперёд');
    this.toEndBtn = playerBtn('⏭', 'В конец');

    this.toStartBtn.addEventListener('click', () => this.toStart());
    this.stepBackBtn.addEventListener('click', () => this.stepBack());
    this.playBtn.addEventListener('click', () => this.togglePlay());
    this.stepFwdBtn.addEventListener('click', () => this.stepForward());
    this.toEndBtn.addEventListener('click', () => this.toEnd());

    controls.append(this.toStartBtn, this.stepBackBtn, this.playBtn, this.stepFwdBtn, this.toEndBtn);
    row1.appendChild(controls);

    this.slider = el('input', { className: 'player__slider', type: 'range', min: '0', max: '0', value: '0' });
    this.slider.addEventListener('input', () => {
      if (this.model) {
        this.current = parseInt(this.slider.value, 10);
        this.emit();
      }
    });
    row1.appendChild(this.slider);

    this.counter = el('span', { className: 'player__counter', text: '0 / 0' });
    row1.appendChild(this.counter);
    player.appendChild(row1);

    const row2 = el('div', { className: 'player__row' });
    this.speedSelect = el('select', { className: 'select player__speed', 'aria-label': 'Скорость' });
    for (const s of SPEEDS) {
      const opt = el('option', { value: String(s), text: `${s}x` });
      this.speedSelect.appendChild(opt);
    }
    this.speedSelect.value = '1';
    this.speedSelect.addEventListener('change', () => {
      this.speed = parseFloat(this.speedSelect.value);
      if (this.playing) this.restartTimer();
    });
    row2.appendChild(this.speedSelect);

    this.lineLabel = el('span', { className: 'player__line', text: 'Строка: —' });
    row2.appendChild(this.lineLabel);
    row2.appendChild(el('span', { className: 'grow' }));
    row2.appendChild(el('span', { className: 'player__label', text: 'жёлтый — чтение · красный — запись · зелёный — на месте' }));

    player.appendChild(row2);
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
    this.updatePlayIcon();
    this.emit();
  }

  clear(): void {
    this.stopTimer();
    this.model = null;
    this.current = 0;
    this.slider.max = '0';
    this.slider.value = '0';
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

  dispose(): void {
    this.stopTimer();
  }

  private emit(): void {
    const frame = this.model?.frames[this.current] ?? null;
    if (this.model) {
      this.slider.value = String(this.current);
      this.counter.textContent = `${this.current} / ${this.model.frames.length - 1}`;
    } else {
      this.counter.textContent = '0 / 0';
    }
    if (frame) {
      this.lineLabel.textContent = `Строка: ${frame.line || '—'} · Событие ${frame.seq}`;
    } else {
      this.lineLabel.textContent = 'Строка: —';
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
    this.playBtn.disabled = !this.model || this.model.frames.length === 0;
  }

  private updatePlayIcon(): void {
    this.playBtn.textContent = this.playing ? '⏸' : '▶';
    this.playBtn.title = this.playing ? 'Пауза' : 'Воспроизвести';
  }

  togglePlay(): void {
    if (!this.model) return;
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
    const delay = Math.max(40, Math.round(600 / this.speed));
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
    this.current++;
    this.emit();
  }

  stepForward(): void {
    if (!this.model) return;
    this.pause();
    if (this.current < this.model.frames.length - 1) {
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
}

function playerBtn(text: string, title: string, extraClass = ''): HTMLButtonElement {
  return el('button', {
    className: `player__btn ${extraClass}`.trim(),
    'aria-label': title,
    title,
    text,
  });
}
