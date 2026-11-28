// Типизированные вызовы REST API панели преподавателя (задания, группы, занятия,
// активность, защита решения). Базовые типы — из ./types.
import { getJson, postJson, request } from './client';
import type {
  ExecutionResult,
  ExecutionStatus,
  MethodParameter,
  ProblemCategory,
  ProblemLevel,
  SubmissionView,
} from './types';

// ---------- Задания ----------

export interface TestCaseEditorView {
  id: number;
  name: string;
  isPublic: boolean;
  category: string;
  inputJson: string;
  expectedJson: string;
  isLarge: boolean;
}

export interface ProblemEditorView {
  id: number;
  slug: string;
  order: number;
  title: string;
  level: ProblemLevel;
  levelDisplay: string;
  category: ProblemCategory;
  categoryDisplay: string;
  description: string;
  formalStatement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  examples: string;
  methodSignature: string;
  methodName: string;
  returnType: string;
  parameters: MethodParameter[];
  starterCode: string;
  complexity: string | null;
  hints: string[];
  visualization: string;
  referenceSolution: string;
  archived: boolean;
  tests: TestCaseEditorView[];
}

export interface TestCaseSeedPayload {
  name: string;
  isPublic: boolean;
  category: string;
  inputJson: string;
  expectedJson: string;
  isLarge: boolean;
}

/** Тело POST /api/teacher/problems и PUT /api/teacher/problems/{slug}. */
export interface TaskSeedPayload {
  slug: string;
  order: number;
  title: string;
  level: ProblemLevel;
  category: ProblemCategory;
  description: string;
  formalStatement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  examples: string;
  methodSignature: string;
  methodName: string;
  returnType: string;
  parameters: MethodParameter[];
  starterCode: string;
  complexity: string | null;
  hints: string[];
  visualization: string;
  referenceSolution: string;
  tests: TestCaseSeedPayload[];
}

// ---------- Группы ----------

export interface GroupView {
  id: number;
  name: string;
  joinCode: string;
  createdAt: string;
  studentCount: number;
}

export interface RotateCodeView {
  id: number;
  name: string;
  joinCode: string;
}

// ---------- Занятия ----------

export interface SessionProblemView {
  problemId: number;
  slug: string;
  title: string;
  order: number;
  isMandatory: boolean;
  archived: boolean;
}

export interface SessionView {
  id: number;
  groupId: number;
  groupName: string;
  title: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
  showRating: boolean;
  problems: SessionProblemView[];
}

export interface SessionSummaryView {
  id: number;
  groupId: number;
  groupName: string;
  title: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
  showRating: boolean;
  problemCount: number;
  mandatoryCount: number;
  optionalCount: number;
}

export interface SessionProblemPayload {
  problemId: number;
  isMandatory: boolean;
}

/** Тело POST /api/teacher/sessions и PUT /api/teacher/sessions/{id}. */
export interface SessionUpsertPayload {
  groupId: number;
  title: string;
  startTime: string;
  endTime: string;
  showRating: boolean;
  problems: SessionProblemPayload[];
}

// ---------- Активность ----------

export interface ActivitySubmissionView {
  id: number;
  studentId: number;
  studentName: string;
  problemSlug: string;
  problemTitle: string;
  status: ExecutionStatus;
  statusMessage: string;
  passedCount: number;
  totalCount: number;
  needsReview: boolean;
  needsOralDefense: boolean;
  createdAt: string;
}

export interface ActivitySavedSolutionView {
  studentId: number;
  studentName: string;
  problemSlug: string;
  problemTitle: string;
  updatedAt: string;
}

export interface TeacherActivityView {
  submissions: ActivitySubmissionView[];
  saves: ActivitySavedSolutionView[];
}

// ---------- Предсказания ----------

/** Строка статистики «студент × задача» режима «Предскажи следующий шаг». */
export interface PredictStatRowView {
  studentId: number;
  studentName: string;
  problemSlug: string;
  problemTitle: string;
  total: number;
  correct: number;
  accuracy: number;
}

export interface PredictStudentRowView {
  studentId: number;
  studentName: string;
  total: number;
  correct: number;
  accuracy: number;
}

export interface PredictProblemRowView {
  problemSlug: string;
  problemTitle: string;
  total: number;
  correct: number;
  accuracy: number;
}

export interface PredictTotalsView {
  total: number;
  correct: number;
  accuracy: number;
  studentCount: number;
  problemCount: number;
}

export interface TeacherPredictView {
  rows: PredictStatRowView[];
  byStudent: PredictStudentRowView[];
  byProblem: PredictProblemRowView[];
  totals: PredictTotalsView;
}

export interface SavedCodeView {
  studentId: number;
  studentName: string;
  problemSlug: string;
  problemTitle: string;
  code: string | null;
  updatedAt: string | null;
}

// ---------- Защита решения ----------

/** SubmissionView преподавателя дополнен полями режима защиты. */
export type TeacherSubmissionView = SubmissionView & {
  needsReview?: boolean;
  needsOralDefense?: boolean;
};

export interface OralDefenseResponse {
  success: boolean;
  needsOralDefense: boolean;
}

// ---------- Клиент ----------

const enc = encodeURIComponent;

export const teacherApi = {
  // Задания
  problems(): Promise<ProblemEditorView[]> {
    return getJson<ProblemEditorView[]>('/api/teacher/problems');
  },
  createProblem(seed: TaskSeedPayload): Promise<ProblemEditorView> {
    return postJson<ProblemEditorView>('/api/teacher/problems', seed);
  },
  updateProblem(slug: string, seed: TaskSeedPayload): Promise<ProblemEditorView> {
    return request<ProblemEditorView>(`/api/teacher/problems/${enc(slug)}`, {
      method: 'PUT',
      body: JSON.stringify(seed),
    });
  },
  archiveProblem(slug: string, archived: boolean): Promise<ProblemEditorView> {
    return postJson<ProblemEditorView>(`/api/teacher/problems/${enc(slug)}/archive`, { archived });
  },

  // Группы
  groups(): Promise<GroupView[]> {
    return getJson<GroupView[]>('/api/teacher/groups');
  },
  createGroup(name: string): Promise<GroupView> {
    return postJson<GroupView>('/api/teacher/groups', { name });
  },
  rotateCode(id: number): Promise<RotateCodeView> {
    return postJson<RotateCodeView>(`/api/teacher/groups/${id}/rotate-code`, {});
  },

  // Занятия
  sessions(): Promise<SessionSummaryView[]> {
    return getJson<SessionSummaryView[]>('/api/teacher/sessions');
  },
  session(id: number): Promise<SessionView> {
    return getJson<SessionView>(`/api/teacher/sessions/${id}`);
  },
  createSession(payload: SessionUpsertPayload): Promise<SessionView> {
    return postJson<SessionView>('/api/teacher/sessions', payload);
  },
  updateSession(id: number, payload: SessionUpsertPayload): Promise<SessionView> {
    return request<SessionView>(`/api/teacher/sessions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  endSession(id: number): Promise<SessionView> {
    return postJson<SessionView>(`/api/teacher/sessions/${id}/end`, {});
  },

  // Активность
  activity(take = 50): Promise<TeacherActivityView> {
    return getJson<TeacherActivityView>(`/api/teacher/activity?take=${encodeURIComponent(take)}`);
  },
  predict(): Promise<TeacherPredictView> {
    return getJson<TeacherPredictView>('/api/teacher/predict');
  },
  savedCode(studentId: number, slug: string): Promise<SavedCodeView> {
    return getJson<SavedCodeView>(`/api/teacher/students/${studentId}/saved/${enc(slug)}`);
  },

  // Защита решения
  visualize(id: number, inputJson: string): Promise<ExecutionResult> {
    return postJson<ExecutionResult>(`/api/teacher/submissions/${id}/visualize`, { inputJson });
  },
  oralDefense(id: number, required: boolean): Promise<OralDefenseResponse> {
    return postJson<OralDefenseResponse>(`/api/teacher/submissions/${id}/oral-defense`, { required });
  },
};
