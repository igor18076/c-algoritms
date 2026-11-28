// Режим «Предскажи следующий шаг» для рабочего пространства студента.
//
// Надстройка над плеером: перед «интересным» событием трассы воспроизведение
// останавливается, студент отвечает на вопрос, а ответ проверяется по
// ФАКТИЧЕСКИМ данным следующего события (не по генеративной модели).
// Если событие не даёт достоверного вопроса, оно просто пропускается.
import { api } from '../../api/api';
import type { PredictScore, PredictQuestionType } from '../../api/types';
import { toastFromError } from '../../core/toast';
import { el } from '../../core/utils';
import type { Player } from './player';
import { buildPredictQuestion, type PredictQuestion } from './predictQuestions';
import type { Frame, TraceModel } from './traceModel';

export interface PredictModeOptions {
  host: HTMLElement;
  player: Player;
  getModel: () => TraceModel | null;
  getSlug: () => string;
}

const TYPE_LABEL: Record<PredictQuestionType, string> = {
  compare: 'Сравнение',
  variable: 'Изменение переменной',
  line: 'Следующая строка',
  return: 'Возврат значения',
};

const TYPE_ICON: Record<PredictQuestionType, string> = {
  compare: '⚖️',
  variable: '🔢',
  line: '📍',
  return: '↩️',
};

const ENABLED_HINT = 'Остановка перед сравнением, изменением переменной, строкой или возвратом.';
const DISABLED_HINT = 'Обычное воспроизведение. Включите режим, чтобы предсказывать следующий шаг.';

export class PredictMode {
  private opts: PredictModeOptions;
  private root: HTMLElement;
  private checkbox: HTMLInputElement;
  private scoreLabel: HTMLElement;
  private hintLabel: HTMLElement;
  private cardHost: HTMLElement;

  private enabled = false;
  private available = false;
  private pending: { fromIndex: number; question: PredictQuestion } | null = null;
  private bypassTo: number | null = null;
  private answered = false;
  private score: PredictScore | null = null;

  constructor(opts: PredictModeOptions) {
    this.opts = opts;
    this.root = el('div', { className: 'predict' });
    this.root.hidden = true;

    const row = el('div', { className: 'predict__row' });
    const label = el('label', { className: 'switch predict__switch' });
    this.checkbox = el('input', { type: 'checkbox', 'aria-label': 'Режим предсказания' });
    this.checkbox.addEventListener('change', () => this.setEnabled(this.checkbox.checked));
    label.append(
      this.checkbox,
      el('span', { className: 'switch__track' }),
      el('span', { className: 'predict__switch-text', text: 'Режим предсказания' }),
    );
    row.appendChild(label);

    this.scoreLabel = el('span', { className: 'badge predict__score' });
    this.scoreLabel.hidden = true;
    row.appendChild(this.scoreLabel);

    this.hintLabel = el('span', { className: 'predict__hint' });
    row.appendChild(this.hintLabel);
    row.appendChild(el('span', { className: 'grow' }));
    this.root.appendChild(row);

    this.cardHost = el('div', { className: 'predict__card-host' });
    this.root.appendChild(this.cardHost);

    opts.host.appendChild(this.root);
    this.updateHint();
  }

  /** Показывать ли тумблер: он появляется только когда трасса загружена. */
  setAvailable(available: boolean): void {
    this.available = available;
    this.root.hidden = !available;
    if (!available) this.clearPending();
    this.updateHint();
  }

  /** Сброс после загрузки новой трассы: вопрос больше не актуален. */
  onTraceLoaded(): void {
    this.clearPending();
    this.bypassTo = null;
    this.updateHint();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.checkbox.checked !== enabled) this.checkbox.checked = enabled;
    if (!enabled) this.clearPending();
    this.updateHint();
  }

  /**
   * Ограничитель перехода плеера. Возвращает false и показывает вопрос,
   * если следующий кадр — «интересное» событие с достоверным ответом.
   */
  canAdvance(from: number, to: number): boolean {
    if (!this.enabled || !this.available) return true;
    if (this.bypassTo !== null && this.bypassTo === to) {
      this.bypassTo = null;
      return true;
    }
    if (this.pending) return false;

    const model = this.opts.getModel();
    if (!model) return true;

    let question: PredictQuestion | null = null;
    try {
      question = buildPredictQuestion(model, to, from);
    } catch {
      question = null;
    }
    if (!question) return true;

    this.pending = { fromIndex: from, question };
    this.answered = false;
    this.renderQuestion();
    return false;
  }

  /** Плеер перешёл на другой кадр — если это не наш вопрос, скрываем карточку. */
  onFrame(frame: Frame | null): void {
    if (!this.pending) return;
    if (!frame || frame.index !== this.pending.fromIndex) this.clearPending();
  }

  dispose(): void {
    this.clearPending();
    this.root.remove();
  }

  // ---------- Внутреннее ----------

  private updateHint(): void {
    if (!this.available) {
      this.hintLabel.textContent = '';
      return;
    }
    this.hintLabel.textContent = this.enabled ? ENABLED_HINT : DISABLED_HINT;
  }

  private updateScore(): void {
    if (!this.score || this.score.total === 0) {
      this.scoreLabel.hidden = true;
      return;
    }
    const { correct, total } = this.score;
    const percent = Math.round((correct / total) * 100);
    this.scoreLabel.hidden = false;
    this.scoreLabel.textContent = `Предсказания: ${correct} из ${total} верно (${percent}%)`;
    this.scoreLabel.title = 'Ваш счёт по этой задаче в режиме предсказаний';
    this.scoreLabel.style.color = percent >= 70 ? 'var(--success)' : percent >= 40 ? 'var(--warning)' : 'var(--danger)';
  }

  private clearPending(): void {
    this.pending = null;
    this.answered = false;
    this.bypassTo = null;
    this.cardHost.replaceChildren();
  }

  private renderQuestion(): void {
    if (!this.pending) return;
    const question = this.pending.question;
    this.cardHost.replaceChildren();

    const card = el('div', { className: 'predict-card' });
    const head = el('div', { className: 'predict-card__head' });
    head.appendChild(el('span', { className: 'predict-card__icon', text: TYPE_ICON[question.type] }));
    head.appendChild(el('span', { className: 'predict-card__type', text: TYPE_LABEL[question.type] }));
    head.appendChild(el('span', { className: 'grow' }));
    const skipBtn = el('button', {
      className: 'btn btn--ghost btn--sm predict-card__skip',
      type: 'button',
      text: 'Пропустить',
      title: 'Показать шаг, не отвечая на вопрос',
    });
    skipBtn.addEventListener('click', () => this.skip());
    head.appendChild(skipBtn);
    card.appendChild(head);

    card.appendChild(el('div', { className: 'predict-card__prompt', text: question.prompt }));
    card.appendChild(el('div', { className: 'predict-card__hint', text: question.hint }));

    const body = el('div', { className: 'predict-card__body' });
    if (question.input === 'choice') {
      const options = el('div', { className: 'predict-card__options' });
      for (const option of question.options) {
        const btn = el('button', { className: 'predict-card__option', type: 'button', text: option });
        btn.addEventListener('click', () => void this.submit(option));
        options.appendChild(btn);
      }
      body.appendChild(options);
    } else {
      const form = el('form', { className: 'predict-card__number' });
      const input = el('input', {
        className: 'input predict-card__input',
        type: 'number',
        step: '1',
        placeholder: 'Введите целое число',
        'aria-label': 'Ваш ответ',
      });
      const submitBtn = el('button', { className: 'btn btn--primary btn--sm', type: 'submit', text: 'Ответить' });
      form.append(input, submitBtn);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const raw = input.value.trim();
        if (!raw || !Number.isFinite(Number(raw))) {
          this.showInputError('Введите целое число.');
          return;
        }
        void this.submit(raw);
      });
      body.appendChild(form);
    }
    card.appendChild(body);
    this.cardHost.appendChild(card);
    const focusable = body.querySelector<HTMLElement>('input, button');
    focusable?.focus();
  }

  private showInputError(message: string): void {
    const body = this.cardHost.querySelector('.predict-card__body');
    if (!body) return;
    let error = body.querySelector<HTMLElement>('.predict-card__error');
    if (!error) {
      error = el('div', { className: 'predict-card__error' });
      body.appendChild(error);
    }
    error.textContent = message;
  }

  private async submit(given: string): Promise<void> {
    if (!this.pending || this.answered) return;
    const { question } = this.pending;
    this.answered = true;

    const isCorrect =
      question.input === 'number'
        ? Number(given) === Number(question.answer)
        : normalizeChoice(given) === normalizeChoice(question.answer);

    this.renderResult(question, isCorrect, given);
    try {
      const res = await api.predict(this.opts.getSlug(), question.type, isCorrect);
      this.score = res.score;
      this.updateScore();
    } catch (err) {
      toastFromError(err);
    }
  }

  private renderResult(question: PredictQuestion, isCorrect: boolean, given: string): void {
    this.cardHost.replaceChildren();
    const card = el('div', { className: 'predict-card predict-card--result' });

    const result = el('div', {
      className: `predict-card__result ${isCorrect ? 'predict-card__result--ok' : 'predict-card__result--bad'}`,
    });
    result.appendChild(el('span', { className: 'predict-card__result-icon', text: isCorrect ? '✅' : '❌' }));
    result.appendChild(el('span', {
      className: 'predict-card__result-title',
      text: isCorrect ? 'Верно' : `Неверно, ожидалось «${question.answer}»`,
    }));
    card.appendChild(result);

    if (!isCorrect) {
      card.appendChild(el('div', { className: 'predict-card__given', text: `Ваш ответ: «${given}».` }));
    }
    card.appendChild(el('div', { className: 'predict-card__explain', text: question.explanation }));

    const actions = el('div', { className: 'predict-card__actions' });
    const nextBtn = el('button', {
      className: 'btn btn--primary btn--sm',
      type: 'button',
      text: 'Показать шаг →',
      title: 'Перейти к фактическому следующему шагу трассы',
    });
    nextBtn.addEventListener('click', () => this.revealTarget());
    actions.appendChild(nextBtn);
    card.appendChild(actions);

    this.cardHost.appendChild(card);
    nextBtn.focus();
  }

  private skip(): void {
    if (!this.pending) return;
    this.revealTarget();
  }

  private revealTarget(): void {
    if (!this.pending) return;
    const target = this.pending.question.targetIndex;
    this.clearPending();
    this.bypassTo = target;
    this.opts.player.stepForward();
  }
}

function normalizeChoice(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}
