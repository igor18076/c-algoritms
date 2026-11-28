# AlgoLab — контракт REST API

Базовый URL — корень приложения (`/`). Все ответы — JSON в кодировке UTF-8. Поля `camelCase`.
Аутентификация — cookie (Forms/сессия). Студент входит по коду группы и ФИО, преподаватель — по логину/паролю.

## Роли и доступ
- `Student` — рабочее пространство, запуск/проверка/визуализация.
- `Teacher` — панель мониторинга, просмотр решений, CSV, CRUD.

## Аутентификация

### POST /api/auth/login
Тело (студент): `{ "joinCode": "ABC123", "fullName": "Иванов Иван" }`
Тело (преподаватель): `{ "username": "teacher", "password": "..." }`
Ответ: `{ "success": true, "role": "Student", "fullName": "Иванов Иван", "groupName": "Группа 1" }` либо `{ "success": false, "error": "Неверный код группы" }`.

### GET /api/auth/me
Ответ: `{ "role": "Student"|"Teacher"|null, "fullName": "...", "groupName": "..." }`.

### POST /api/auth/logout
Ответ: `{ "success": true }`.

## Задачи (студент)

### GET /api/problems
Список задач (без эталонов и скрытых тестов):
`[{ "slug": "linear-search", "order": 1, "title": "Линейный поиск", "level": "Beginner", "levelDisplay": "Начальный", "category": "Search", "categoryDisplay": "Поиск", "status": "Solved"|"InProgress"|"HasErrors"|"NotStarted" }]`

### GET /api/problems/{slug}
Объект `ProblemView` (см. `src/AlgoLab.Core/Contracts/ProblemView.cs`): название, описание, условие, ограничения, примеры, сигнатура, заготовка, подсказки, настройки визуализации, открытые тесты (`publicTests: [{name,input,expected}]`), автосохранённый код (`lastCode`), статус.

## Запуск и проверка

### POST /api/problems/{slug}/run
Тело: `{ "code": "...", "inputJson": "[[5,3,1,4],3]", "trace": true }`
Ответ — `ExecutionResult` (см. `src/AlgoLab.Core/Execution/ExecutionResult.cs`): `status`, `statusMessage`, `resultJson`, `trace` (массив `TraceEvent` при trace=true), `stats`, `timeMs`, `exceptionType/message/line`.

`inputJson` — JSON-массив аргументов метода (напр. `[[5,3,1,4],3]` для `(int[] array, int target)`).

### POST /api/problems/{slug}/check
Тело: `{ "code": "..." }`
Ответ — `TestReport` (см. `src/AlgoLab.Core/Contracts/TestReport.cs`): `status`, `compile` (diagnostics + violations), `tests` (по открытым тестам показываются expected/actual; по скрытым — только статус), `score`, `passedCount/totalCount`.

### POST /api/problems/{slug}/save
Тело: `{ "code": "..." }` — автосохранение. Ответ `{ "success": true }`.

### GET /api/problems/{slug}/submissions
История попыток: `[{ "id": 1, "status": "Accepted", "statusMessage": "...", "passedCount": 20, "totalCount": 20, "score": 90, "createdAt": "..." }]`.

### GET /api/me/progress
`[{ "slug": "linear-search", "status": "Solved", "score": 90, "attempts": 3 }]`.

### POST /api/problems/{slug}/predict
Режим «Предскажи следующий шаг» (роль `Student`).
Тело: `{ "questionType": "compare"|"variable"|"line"|"return", "isCorrect": true }`.
Правильность ответа проверяется на клиенте по фактической трассе; сервер сохраняет
результат попытки. Ответ — накопленный счёт студента по задаче:
`{ "score": { "correct": 3, "total": 4 } }`.

## Анализ эффективности

### POST /api/benchmark
Тело: `{ "slug": "bubble-sort", "codes": ["<код1>", "<код2>"], "sizes": [10,50,100,500,1000] }`
Ответ: `{ "series": [{ "label": "Решение 1", "points": [{ "size": 10, "comparisons": 45, "arrayReads": 90, "arrayWrites": 45, "timeMs": 0 }] }] }`.
Замеры времени выполняются без инструментирования (отдельно от трассировки).

## Панель преподавателя

### GET /api/teacher/dashboard
`DashboardView`: `studentCount`, `solvedCount`, `acceptedCount`, `errorCount`, `problems: [{slug,title,order}]`, `rows: [{ studentId, studentName, cells: [{slug, status, attempts, score}] }]`.
`status` ∈ `NotStarted | InProgress | HasErrors | Solved`.

### GET /api/teacher/submissions/{id}
`SubmissionView`: код, статус, отчёт (reportJson), трасса (traceJson), статистика.

### POST /api/teacher/submissions/{id}/review
Тело: `{ "readability": 8, "algorithm": 15 }` — ручная оценка. Ответ `{ "success": true }`.

### GET /api/teacher/export.csv
CSV (UTF-8 с BOM, разделитель `;`): строки — студенты, столбцы — задачи + итог.

### POST /api/teacher/rating
Тело: `{ "enabled": true }` — вкл/выкл отображение рейтинга.

### GET /api/teacher/activity
Последние попытки и сохранения: `{ "submissions": [...], "saves": [...] }`.

### GET /api/teacher/predict
Агрегированная статистика режима «Предскажи следующий шаг»:
`{ "rows": [{ "studentId": 1, "studentName": "...", "problemSlug": "linear-search", "problemTitle": "...", "total": 5, "correct": 4, "accuracy": 0.8 }], "byStudent": [...], "byProblem": [...], "totals": { "total": 12, "correct": 9, "accuracy": 0.75, "studentCount": 3, "problemCount": 2 } }`.

## Справочно (типы)
- `ExecutionStatus` ∈ `Accepted | WrongAnswer | CompilationError | RuntimeError | TimeLimitExceeded | MemoryLimitExceeded | ConstraintViolation | InternalError`.
- `TraceEvent` (см. `src/AlgoLab.Core/Tracing/TraceEvent.cs`): `seq`, `type` (`Line|ArrayRead|ArrayWrite|Swap|Compare|VariableSet|Branch|LoopIteration|MethodEnter|MethodExit|Return|ExceptionThrown|Snapshot`), `line`, `depth`, `method`, `array`, `index`, `value`, `oldValue`, `newValue`, `indexA/indexB/valueA/valueB`, `left/right/op/result`, `name/varType/stringValue`, `loopLine/iteration`, `snapshot`, `message/exceptionType`.
- `TraceStats`: `comparisons`, `arrayReads`, `arrayWrites`, `swaps`, `iterations`, `methodCalls`, `maxDepth`, `events`, `truncated`.

## Цвета визуализации (раздел 8 ТЗ)
- Синий `#3b82f6` — обычный элемент.
- Жёлтый `#eab308` — сравниваемый.
- Красный `#ef4444` — изменяемый.
- Фиолетовый `#8b5cf6` — опорный (pivot).
- Зелёный `#22c55e` — подтверждённая/отсортированная область.
- Серый `#9ca3af` — исключённая область.

Не полагаться только на цвет: добавлять подписи значений и обозначения ролей.
