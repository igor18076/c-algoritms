// Типизированные вызовы REST API (см. docs/API.md).
import { getJson, postJson, request } from './client';
import type {
  AuthMe,
  BenchmarkResult,
  DashboardView,
  ExecutionResult,
  LoginResponse,
  ProblemListItem,
  ProblemView,
  PredictQuestionType,
  PredictResponse,
  ProgressItem,
  SubmissionListItem,
  SubmissionView,
  TestReport,
} from './types';

export const api = {
  // Аутентификация
  loginStudent(joinCode: string, fullName: string): Promise<LoginResponse> {
    return postJson<LoginResponse>('/api/auth/login', { joinCode, fullName });
  },
  loginTeacher(username: string, password: string): Promise<LoginResponse> {
    return postJson<LoginResponse>('/api/auth/login', { username, password });
  },
  me(): Promise<AuthMe> {
    return getJson<AuthMe>('/api/auth/me');
  },
  logout(): Promise<{ success: boolean }> {
    return postJson<{ success: boolean }>('/api/auth/logout', {});
  },

  // Задачи
  problems(): Promise<ProblemListItem[]> {
    return getJson<ProblemListItem[]>('/api/problems');
  },
  problem(slug: string): Promise<ProblemView> {
    return getJson<ProblemView>(`/api/problems/${encodeURIComponent(slug)}`);
  },
  run(slug: string, code: string, inputJson: string, trace: boolean): Promise<ExecutionResult> {
    return postJson<ExecutionResult>(`/api/problems/${encodeURIComponent(slug)}/run`, {
      code,
      inputJson,
      trace,
    });
  },
  check(slug: string, code: string): Promise<TestReport> {
    return postJson<TestReport>(`/api/problems/${encodeURIComponent(slug)}/check`, { code });
  },
  save(slug: string, code: string): Promise<{ success: boolean }> {
    return postJson<{ success: boolean }>(`/api/problems/${encodeURIComponent(slug)}/save`, { code });
  },
  submissions(slug: string): Promise<SubmissionListItem[]> {
    return getJson<SubmissionListItem[]>(`/api/problems/${encodeURIComponent(slug)}/submissions`);
  },
  /** Индивидуальный воспроизводимый набор входных данных для студента. */
  individualInput(slug: string): Promise<{ inputJson: string }> {
    return getJson<{ inputJson: string }>(`/api/problems/${encodeURIComponent(slug)}/individual-input`);
  },
  /** Режим «Предскажи следующий шаг»: сохранить результат проверенного ответа. */
  predict(slug: string, questionType: PredictQuestionType, isCorrect: boolean): Promise<PredictResponse> {
    return postJson<PredictResponse>(`/api/problems/${encodeURIComponent(slug)}/predict`, {
      questionType,
      isCorrect,
    });
  },
  progress(): Promise<ProgressItem[]> {
    return getJson<ProgressItem[]>('/api/me/progress');
  },

  // Анализ эффективности
  benchmark(slug: string, codes: string[], sizes: number[]): Promise<BenchmarkResult> {
    return postJson<BenchmarkResult>('/api/benchmark', { slug, codes, sizes });
  },

  // Панель преподавателя
  dashboard(): Promise<DashboardView> {
    return getJson<DashboardView>('/api/teacher/dashboard');
  },
  submission(id: number): Promise<SubmissionView> {
    return getJson<SubmissionView>(`/api/teacher/submissions/${id}`);
  },
  reviewSubmission(id: number, readability: number, algorithm: number): Promise<{ success: boolean }> {
    return postJson<{ success: boolean }>(`/api/teacher/submissions/${id}/review`, {
      readability,
      algorithm,
    });
  },
  // CSV-выгрузка скачивается напрямую через <a href> (cookie-сессия передаётся same-origin).
  exportCsvUrl: '/api/teacher/export.csv',
  setRating(enabled: boolean): Promise<{ success: boolean }> {
    return postJson<{ success: boolean }>('/api/teacher/rating', { enabled });
  },
};
