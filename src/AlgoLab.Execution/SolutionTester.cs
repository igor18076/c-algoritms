using AlgoLab.Compiler;
using AlgoLab.Core.Contracts;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;

namespace AlgoLab.Execution;

/// <summary>Движок автопроверки решений: компиляция, запуск всех тестов, оценивание.</summary>
public sealed class SolutionTester
{
    private readonly CSharpCompiler _compiler = new();
    private readonly ConcurrentRunner _runner;

    public SolutionTester(ExecutionLimits limits, string runnerDll)
    {
        _runner = new ConcurrentRunner(limits, runnerDll);
    }

    /// <summary>Одиночный запуск на произвольных входных данных (для «Запустить код» и «Визуализация»).</summary>
    public async Task<ExecutionResult> RunAsync(TaskSeed task, string code, string inputJson, bool trace, CancellationToken ct = default)
    {
        var compile = _compiler.Compile(task, code, new CompilerOptions
        {
            Instrumentation = trace ? InstrumentationLevel.Full : InstrumentationLevel.CountersOnly,
            RecordLines = trace,
        });
        if (!compile.Success)
        {
            return new ExecutionResult
            {
                Status = ExecutionStatus.CompilationError,
                StatusMessage = FormatCompile(compile),
            };
        }

        var dir = WriteTemp(compile.Assembly!, "run");
        try
        {
            var dll = Path.Combine(dir, "solution.dll");
            return await _runner.RunAsync(Manifest(dll, task, inputJson, trace), ct);
        }
        finally
        {
            Cleanup(dir);
        }
    }

    /// <summary>Полная проверка решения по всем тестам.</summary>
    public async Task<TestReport> CheckAsync(TaskSeed task, string code, CancellationToken ct = default)
    {
        var report = new TestReport
        {
            TotalCount = task.Tests.Count,
            HiddenCount = task.Tests.Count(t => !t.IsPublic),
        };

        var compile = _compiler.Compile(task, code, new CompilerOptions
        {
            Instrumentation = InstrumentationLevel.CountersOnly,
            RecordLines = false,
        });
        report.Compile = compile;

        if (!compile.Success)
        {
            report.Status = ExecutionStatus.CompilationError;
            report.StatusMessage = "Ошибка компиляции";
            report.Score = ScoreCompilationError(compile);
            return report;
        }

        byte[]? noneAssembly = null;
        if (task.Tests.Any(t => t.IsLarge))
        {
            var none = _compiler.Compile(task, code, new CompilerOptions
            {
                Instrumentation = InstrumentationLevel.None,
                EnforceIndependence = false,
            });
            if (none.Success) noneAssembly = none.Assembly;
        }

        var dir = WriteTemp(compile.Assembly!, "check");
        try
        {
            var normalDll = Path.Combine(dir, "solution.dll");
            string? noneDll = null;
            if (noneAssembly is not null)
            {
                noneDll = Path.Combine(dir, "solution-none.dll");
                File.WriteAllBytes(noneDll, noneAssembly);
            }

            var runs = task.Tests.Select(t => RunTestAsync(task, t, normalDll, noneDll, ct));
            var results = (await Task.WhenAll(runs)).ToList();
            report.Tests = results;

            int passed = results.Count(r => r.Status == ExecutionStatus.Accepted);
            report.PassedCount = passed;
            report.Status = OverallStatus(results);
            report.StatusMessage = StatusText(report.Status, passed, results.Count);
            report.Score = ComputeScore(task, compile, results);
            return report;
        }
        finally
        {
            Cleanup(dir);
        }
    }

    private async Task<TestCaseResult> RunTestAsync(TaskSeed task, TestCaseSeed test, string normalDll, string? noneDll, CancellationToken ct)
    {
        var run = await _runner.RunAsync(Manifest(normalDll, task, test.InputJson, trace: false), ct);

        long timeMs = run.TimeMs;
        if (test.IsLarge && noneDll is not null)
        {
            var runNone = await _runner.RunAsync(Manifest(noneDll, task, test.InputJson, trace: false), ct);
            timeMs = runNone.TimeMs;
        }

        var tcr = new TestCaseResult
        {
            Name = test.Name,
            IsPublic = test.IsPublic,
            Category = test.Category,
            Status = run.Status,
            Actual = run.ResultJson,
            TimeMs = timeMs,
            Stats = run.Stats,
            Error = run.StatusMessage,
        };

        if (run.Status == ExecutionStatus.Accepted)
        {
            var (pass, msg) = ResultComparer.Compare(task, test.InputJson, test.ExpectedJson, run.ResultJson);
            tcr.Status = pass ? ExecutionStatus.Accepted : ExecutionStatus.WrongAnswer;
            if (!pass) tcr.Error = msg;
        }

        // Ожидаемый результат показываем только для открытых тестов.
        tcr.Expected = test.IsPublic ? test.ExpectedJson : "";
        return tcr;
    }

    private static RunManifest Manifest(string dll, TaskSeed task, string inputJson, bool trace) => new()
    {
        SolutionPath = dll,
        MethodName = task.MethodName,
        ParameterTypes = task.Parameters.Select(p => p.Type).ToList(),
        ArgsJson = inputJson,
        TraceEnabled = trace,
        RecordLines = trace,
    };

    private static ExecutionStatus OverallStatus(List<TestCaseResult> results)
    {
        if (results.All(r => r.Status == ExecutionStatus.Accepted)) return ExecutionStatus.Accepted;
        if (results.Any(r => r.Status == ExecutionStatus.RuntimeError)) return ExecutionStatus.RuntimeError;
        if (results.Any(r => r.Status == ExecutionStatus.TimeLimitExceeded)) return ExecutionStatus.TimeLimitExceeded;
        if (results.Any(r => r.Status == ExecutionStatus.MemoryLimitExceeded)) return ExecutionStatus.MemoryLimitExceeded;
        if (results.Any(r => r.Status == ExecutionStatus.ConstraintViolation)) return ExecutionStatus.ConstraintViolation;
        return ExecutionStatus.WrongAnswer;
    }

    private static string StatusText(ExecutionStatus status, int passed, int total)
    {
        return status switch
        {
            ExecutionStatus.Accepted => "Решение принято",
            ExecutionStatus.WrongAnswer => $"Неверный ответ ({passed} из {total} тестов пройдено)",
            ExecutionStatus.RuntimeError => "Ошибка выполнения",
            ExecutionStatus.TimeLimitExceeded => "Превышено время исполнения",
            ExecutionStatus.MemoryLimitExceeded => "Превышен объём памяти",
            ExecutionStatus.ConstraintViolation => "Нарушено ограничение задания",
            _ => "Ошибка",
        };
    }

    private ScoreResult ComputeScore(TaskSeed task, CompilationResult compile, List<TestCaseResult> results)
    {
        int total = results.Count;
        int passed = results.Count(r => r.Status == ExecutionStatus.Accepted);
        int correctness = total == 0 ? 0 : (int)Math.Round(60.0 * passed / total);

        var score = new ScoreResult { Correctness = correctness };

        if (compile.Violations.Count > 0)
        {
            score.Algorithm = 0;
            score.Efficiency = 0;
            score.Notes.Add("Использованы запрещённые методы: " + string.Join("; ", compile.Violations));
        }
        else
        {
            // Поиск крупнейшего теста с доступной статистикой.
            int bestIdx = -1;
            int bestSize = -1;
            for (int i = 0; i < results.Count; i++)
            {
                if (results[i].Stats is null) continue;
                int size = ResultComparer.InputArrayLength(task.Tests[i].InputJson);
                if (size > bestSize) { bestSize = size; bestIdx = i; }
            }

            var (ok, note) = bestIdx >= 0
                ? ComplexityAnalyzer.Check(task.Complexity, bestSize, results[bestIdx].Stats!)
                : (true, "");

            if (!ok)
            {
                score.Algorithm = 0;
                score.Efficiency = 0;
                score.Notes.Add(note);
            }
            else
            {
                score.Algorithm = 20;
                score.Efficiency = 10;
                if (!string.IsNullOrEmpty(note))
                {
                    score.Notes.Add(note);
                    score.NeedsReview = true;
                }
                if (task.Complexity is not null && bestIdx < 0 && total > 0)
                {
                    score.NeedsReview = true;
                    score.Notes.Add("Не удалось измерить показатели для проверки сложности — требуется ручная проверка.");
                }
            }
        }

        score.Total = score.Correctness + score.Algorithm + score.Efficiency + (score.Readability ?? 0);
        return score;
    }

    private static ScoreResult ScoreCompilationError(CompilationResult compile)
    {
        return new ScoreResult
        {
            Correctness = 0,
            Algorithm = 0,
            Efficiency = 0,
            Notes = { "Ошибка компиляции: " + FormatCompile(compile) },
        };
    }

    private static string FormatCompile(CompilationResult compile)
    {
        var first = compile.Diagnostics.FirstOrDefault(d => d.IsError);
        if (first is null) return "Ошибка компиляции";
        return $"Строка {first.Line}: {first.Message}";
    }

    private static string WriteTemp(byte[] assembly, string kind)
    {
        var dir = Path.Combine(Path.GetTempPath(), $"algolab-{kind}-{Guid.NewGuid():N}");
        Directory.CreateDirectory(dir);
        File.WriteAllBytes(Path.Combine(dir, "solution.dll"), assembly);
        return dir;
    }

    private static void Cleanup(string dir)
    {
        try { Directory.Delete(dir, recursive: true); } catch { /* останется для ОС */ }
    }
}
