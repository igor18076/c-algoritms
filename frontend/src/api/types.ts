// Типы, зеркалящие контракты backend (camelCase), см. docs/API.md и src/AlgoLab.Core/Contracts.

export type Role = 'Student' | 'Teacher';

export type ExecutionStatus =
  | 'Accepted'
  | 'WrongAnswer'
  | 'CompilationError'
  | 'RuntimeError'
  | 'TimeLimitExceeded'
  | 'MemoryLimitExceeded'
  | 'ConstraintViolation'
  | 'InternalError';

export type CellStatus = 'NotStarted' | 'InProgress' | 'HasErrors' | 'Solved';

export type TraceEventType =
  | 'Line'
  | 'ArrayRead'
  | 'ArrayWrite'
  | 'Swap'
  | 'Compare'
  | 'VariableSet'
  | 'Branch'
  | 'LoopIteration'
  | 'MethodEnter'
  | 'MethodExit'
  | 'Return'
  | 'ExceptionThrown'
  | 'Snapshot';

export type ProblemLevel = 'Beginner' | 'Basic' | 'Intermediate' | 'Advanced';
export type ProblemCategory = 'Search' | 'Sorting' | 'Array';

export interface TraceEvent {
  seq: number;
  type: TraceEventType;
  line: number;
  depth: number;
  method?: string | null;
  array?: string | null;
  index?: number | null;
  value?: number | null;
  oldValue?: number | null;
  newValue?: number | null;
  indexA?: number | null;
  indexB?: number | null;
  valueA?: number | null;
  valueB?: number | null;
  left?: number | null;
  right?: number | null;
  op?: string | null;
  result?: boolean | null;
  name?: string | null;
  varType?: string | null;
  stringValue?: string | null;
  loopLine?: number | null;
  iteration?: number | null;
  snapshot?: number[] | null;
  message?: string | null;
  exceptionType?: string | null;
}

export interface TraceStats {
  comparisons: number;
  arrayReads: number;
  arrayWrites: number;
  swaps: number;
  iterations: number;
  methodCalls: number;
  maxDepth: number;
  events: number;
  truncated: boolean;
}

export interface ExecutionResult {
  status: ExecutionStatus;
  statusMessage: string;
  output: string;
  resultJson?: string | null;
  trace?: TraceEvent[] | null;
  stats?: TraceStats | null;
  timeMs: number;
  exceptionType?: string | null;
  exceptionMessage?: string | null;
  exceptionLine?: number | null;
  traceTruncated: boolean;
}

export interface CompileDiagnostic {
  severity: string;
  line: number;
  column: number;
  message: string;
  code: string;
  isError: boolean;
}

export interface CompilationResult {
  success: boolean;
  diagnostics: CompileDiagnostic[];
  violations: string[];
}

export interface PublicTestCase {
  name: string;
  input: string;
  expected: string;
}

export interface MethodParameter {
  name: string;
  type: string;
}

export interface ProblemView {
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
  complexity?: string | null;
  hints: string[];
  visualization: string;
  publicTests: PublicTestCase[];
  lastCode?: string | null;
  status: CellStatus;
}

export interface ProblemListItem {
  slug: string;
  order: number;
  title: string;
  level: ProblemLevel;
  levelDisplay: string;
  category: ProblemCategory;
  categoryDisplay: string;
  status: CellStatus;
}

export interface TestCaseResult {
  name: string;
  isPublic: boolean;
  category: string;
  status: ExecutionStatus;
  expected: string;
  actual?: string | null;
  timeMs: number;
  stats?: TraceStats | null;
  error?: string | null;
}

export interface ScoreResult {
  correctness: number;
  algorithm: number;
  efficiency: number;
  readability?: number | null;
  total: number;
  maxTotal: number;
  notes: string[];
  needsReview: boolean;
}

export interface TestReport {
  status: ExecutionStatus;
  statusMessage: string;
  compile: CompilationResult;
  tests: TestCaseResult[];
  score?: ScoreResult | null;
  passedCount: number;
  totalCount: number;
  hiddenCount: number;
}

export interface SubmissionListItem {
  id: number;
  status: ExecutionStatus;
  statusMessage: string;
  passedCount: number;
  totalCount: number;
  score: number;
  createdAt: string;
}

export interface ProgressItem {
  slug: string;
  status: CellStatus;
  score: number;
  attempts: number;
}

/** Тип вопроса режима «Предскажи следующий шаг» (совпадает с backend QuestionType). */
export type PredictQuestionType = 'compare' | 'variable' | 'line' | 'return';

/** Счёт студента по задаче в режиме предсказаний. */
export interface PredictScore {
  correct: number;
  total: number;
}

/** Ответ POST /api/problems/{slug}/predict. */
export interface PredictResponse {
  score: PredictScore;
}

export interface AuthMe {
  role: Role | null;
  fullName: string;
  groupName: string;
}

export interface LoginResponse {
  success: boolean;
  role?: Role | null;
  fullName?: string | null;
  groupName?: string | null;
  error?: string | null;
}

export interface ProblemCell {
  slug: string;
  title: string;
  order: number;
}

export interface Cell {
  slug: string;
  status: CellStatus;
  attempts: number;
  score?: number | null;
}

export interface StudentRow {
  studentId: number;
  studentName: string;
  cells: Cell[];
}

export interface DashboardView {
  studentCount: number;
  solvedCount: number;
  acceptedCount: number;
  errorCount: number;
  problems: ProblemCell[];
  rows: StudentRow[];
}

export interface SubmissionView {
  id: number;
  studentName: string;
  problemSlug: string;
  problemTitle: string;
  code: string;
  status: ExecutionStatus;
  statusMessage: string;
  reportJson: string;
  traceJson?: string | null;
  createdAt: string;
}

export interface BenchmarkPoint {
  size: number;
  comparisons: number;
  arrayReads: number;
  arrayWrites: number;
  timeMs: number;
}

export interface BenchmarkSeries {
  label: string;
  points: BenchmarkPoint[];
}

export interface BenchmarkResult {
  series: BenchmarkSeries[];
}

// Расшифровка статусов на русский язык.
export const EXECUTION_STATUS_LABEL: Record<ExecutionStatus, string> = {
  Accepted: 'Принято',
  WrongAnswer: 'Неверный ответ',
  CompilationError: 'Ошибка компиляции',
  RuntimeError: 'Ошибка выполнения',
  TimeLimitExceeded: 'Превышен лимит времени',
  MemoryLimitExceeded: 'Превышен лимит памяти',
  ConstraintViolation: 'Нарушение ограничений',
  InternalError: 'Внутренняя ошибка',
};

export const CELL_STATUS_LABEL: Record<CellStatus, string> = {
  NotStarted: 'Не начата',
  InProgress: 'В работе',
  HasErrors: 'Есть ошибки',
  Solved: 'Решена',
};

export const CELL_STATUS_COLOR: Record<CellStatus, string> = {
  NotStarted: '#9ca3af',
  InProgress: '#3b82f6',
  HasErrors: '#eab308',
  Solved: '#22c55e',
};

export const LEVEL_COLOR: Record<ProblemLevel, string> = {
  Beginner: '#22c55e',
  Basic: '#3b82f6',
  Intermediate: '#eab308',
  Advanced: '#ef4444',
};
