using AlgoLab.Compiler;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;
using AlgoLab.Core.Tracing;
using AlgoLab.Execution;

namespace AlgoLab.Tests;

/// <summary>
/// Проверка сохранения семантики при инструментировании: для каждой конструкции результат
/// исполнения ИСХОДНОГО кода (InstrumentationLevel.None) сравнивается с результатом
/// ИНСТРУМЕНТИРОВАННОГО кода (InstrumentationLevel.Full).
/// </summary>
public class CompilerSemanticsTests
{
    private static readonly CSharpCompiler Compiler = new();

    // ---------- Helpers ----------

    private static TaskSeed Task(string name, string returnType, params (string Name, string Type)[] parameters)
    {
        var ps = parameters.Select(p => new MethodParameter { Name = p.Name, Type = p.Type }).ToList();
        var sig = string.Join(", ", ps.Select(p => $"{p.Type} {p.Name}"));
        return new TaskSeed
        {
            Slug = name.ToLowerInvariant(),
            MethodName = name,
            ReturnType = returnType,
            Parameters = ps,
            MethodSignature = $"public static {returnType} {name}({sig})",
        };
    }

    private static (ExecutionResult Run, CompilationResult Compile) CompileAndRun(
        TaskSeed task, string code, string argsJson, InstrumentationLevel level, bool trace = false, int timeoutMs = 5000)
    {
        var compile = Compiler.Compile(task, code, new CompilerOptions
        {
            Instrumentation = level,
            RecordLines = trace,
        });
        if (!compile.Success)
            return (new ExecutionResult { Status = ExecutionStatus.CompilationError }, compile);

        var dir = Path.Combine(Path.GetTempPath(), "algolab-sem-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            var dll = Path.Combine(dir, "solution.dll");
            File.WriteAllBytes(dll, compile.Assembly!);

            var runnerDll = Path.Combine(AppContext.BaseDirectory, "AlgoLab.Runner.dll");
            var runner = new CodeRunner(new ExecutionLimits { TimeoutMs = timeoutMs }, runnerDll);
            var manifest = new RunManifest
            {
                SolutionPath = dll,
                MethodName = task.MethodName,
                ParameterTypes = task.Parameters.Select(p => p.Type).ToList(),
                ArgsJson = argsJson,
                TraceEnabled = trace,
                RecordLines = trace,
            };
            return (runner.Run(manifest), compile);
        }
        finally
        {
            try { Directory.Delete(dir, recursive: true); } catch { /* игнор */ }
        }
    }

    /// <summary>Проверяет, что None- и Full-инструментирование дают одинаковый результат и статус.</summary>
    private static void AssertEquivalent(TaskSeed task, string code, string argsJson)
    {
        var (noneRun, noneCompile) = CompileAndRun(task, code, argsJson, InstrumentationLevel.None);
        var (fullRun, fullCompile) = CompileAndRun(task, code, argsJson, InstrumentationLevel.Full);

        Assert.True(noneCompile.Success, "None: " + string.Join("; ", noneCompile.Diagnostics.Select(d => d.Message)));
        Assert.True(fullCompile.Success, "Full: " + string.Join("; ", fullCompile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(noneRun.Status, fullRun.Status);
        Assert.Equal(noneRun.ResultJson, fullRun.ResultJson);
    }

    // ---------- 1. Вложенные циклы ----------

    [Fact]
    public void NestedLoops_SemanticsPreserved()
    {
        var task = Task("Nested", "int", ("n", "int"));
        var code = """
            public static int Nested(int n)
            {
                int s = 0;
                for (int i = 0; i < n; i++)
                    for (int j = 0; j < n; j++)
                        s = s + i + j;
                return s;
            }
            """;

        AssertEquivalent(task, code, "[3]");

        var (run, _) = CompileAndRun(task, code, "[3]", InstrumentationLevel.Full);
        Assert.Equal(ExecutionStatus.Accepted, run.Status);
        Assert.Equal("18", run.ResultJson);
    }

    // ---------- 2. Вложенные условия ----------

    [Fact]
    public void NestedConditions_SemanticsPreserved()
    {
        var task = Task("NestedIf", "int", ("x", "int"));
        var code = """
            public static int NestedIf(int x)
            {
                if (x > 100)
                {
                    if (x > 200) return 2;
                    return 1;
                }
                else if (x > 0)
                {
                    return 0;
                }
                else
                {
                    return -1;
                }
            }
            """;

        AssertEquivalent(task, code, "[150]");
        AssertEquivalent(task, code, "[250]");
        AssertEquivalent(task, code, "[50]");
        AssertEquivalent(task, code, "[-5]");
    }

    // ---------- 3. break и continue (включая continue в for) ----------

    [Fact]
    public void BreakAndContinue_ForLoop_SemanticsPreserved()
    {
        var task = Task("Skip", "int", ("array", "int[]"));
        var code = """
            public static int Skip(int[] array)
            {
                int s = 0;
                for (int i = 0; i < array.Length; i++)
                {
                    if (array[i] < 0) continue;
                    if (array[i] == 100) break;
                    s = s + array[i];
                }
                return s;
            }
            """;

        AssertEquivalent(task, code, "[[1,2,-3,4,100,5,6]]");

        var (run, _) = CompileAndRun(task, code, "[[1,2,-3,4,100,5,6]]", InstrumentationLevel.Full);
        Assert.Equal("7", run.ResultJson); // continue не ломает инкремент i в for
    }

    [Fact]
    public void WhileAndDoWhile_SemanticsPreserved()
    {
        var task = Task("Loops", "int", ("array", "int[]"));
        var code = """
            public static int Loops(int[] array)
            {
                int s = 0;
                int i = 0;
                while (i < array.Length)
                {
                    if (array[i] == 0) { i++; continue; }
                    s = s + array[i];
                    i++;
                }
                int j = 0;
                do
                {
                    s = s + j;
                    j++;
                } while (j < 3);
                return s;
            }
            """;

        AssertEquivalent(task, code, "[[0,1,0,2]]");

        var (run, _) = CompileAndRun(task, code, "[[0,1,0,2]]", InstrumentationLevel.Full);
        Assert.Equal("6", run.ResultJson);
    }

    // ---------- 4. Несколько return ----------

    [Fact]
    public void MultipleReturns_SemanticsPreserved()
    {
        var task = Task("Multi", "int", ("x", "int"));
        var code = """
            public static int Multi(int x)
            {
                if (x == 1) return 10;
                if (x == 2) return 20;
                if (x == 3) return 30;
                return 0;
            }
            """;

        AssertEquivalent(task, code, "[2]");
        AssertEquivalent(task, code, "[4]");
        AssertEquivalent(task, code, "[1]");
    }

    // ---------- 5. Префиксный/постфиксный инкремент локальных ----------

    [Fact]
    public void IncrementDecrementLocals_SemanticsPreserved()
    {
        var task = Task("Inc", "int", ("n", "int"));
        var code = """
            public static int Inc(int n)
            {
                int a = n;
                int b = n;
                a++;
                ++b;
                int x = a++;
                int y = ++b;
                a--;
                --b;
                return a * 1000 + b * 100 + x * 10 + y;
            }
            """;

        AssertEquivalent(task, code, "[5]");

        var (run, _) = CompileAndRun(task, code, "[5]", InstrumentationLevel.Full);
        Assert.Equal("6667", run.ResultJson);
    }

    // ---------- 6. Составные присваивания локальным ----------

    [Fact]
    public void CompoundAssignmentLocals_SemanticsPreserved()
    {
        var task = Task("Comp", "int", ("array", "int[]"));
        var code = """
            public static int Comp(int[] array)
            {
                int x = 10;
                x += 1;
                x -= 2;
                x *= 3;
                x /= 3;
                x %= 4;
                x += array[0];
                x -= array[1];
                return x;
            }
            """;

        AssertEquivalent(task, code, "[[2,1]]");

        var (run, _) = CompileAndRun(task, code, "[[2,1]]", InstrumentationLevel.Full);
        Assert.Equal("2", run.ResultJson);
    }

    // ---------- 7. Выражения с побочными эффектами ----------

    [Fact]
    public void SideEffectExpressions_SemanticsPreserved()
    {
        var task = Task("Side", "int", ("array", "int[]"));
        var code = """
            public static int Side(int[] array)
            {
                int i = 0;
                int a = array[i++];
                int b = array[i++];
                int c = array[i];
                array[0] = array[1] + array[2];
                return a + b + c + array[0];
            }
            """;

        AssertEquivalent(task, code, "[[1,2,3]]");

        var (run, _) = CompileAndRun(task, code, "[[1,2,3]]", InstrumentationLevel.Full);
        Assert.Equal("11", run.ResultJson);
    }

    [Fact]
    public void NestedIndexRead_SemanticsPreserved()
    {
        var task = Task("NestedIdx", "int", ("array", "int[]"));
        var code = """
            public static int NestedIdx(int[] array)
            {
                int i = 1;
                return array[array[i]];
            }
            """;

        AssertEquivalent(task, code, "[[10,2,30]]");
    }

    // ---------- 8. Короткое замыкание && / || ----------

    [Fact]
    public void ShortCircuit_SemanticsPreserved()
    {
        var task = Task("Guard", "int", ("array", "int[]"));
        var code = """
            public static int Guard(int[] array)
            {
                if (array.Length > 0 && array[0] == 0) return 0;
                if (array.Length == 0 || array[0] == 7) return 1;
                return 2;
            }
            """;

        AssertEquivalent(task, code, "[[]]");   // не должно быть выхода за границы
        AssertEquivalent(task, code, "[[0]]");
        AssertEquivalent(task, code, "[[5]]");
        AssertEquivalent(task, code, "[[7]]");

        var (run, _) = CompileAndRun(task, code, "[[]]", InstrumentationLevel.Full);
        Assert.Equal(ExecutionStatus.Accepted, run.Status);
        Assert.Equal("1", run.ResultJson);
    }

    // ---------- 9. Обмен через temp и через кортежи ----------

    [Fact]
    public void SwapViaTemp_EmitsSwapEvent()
    {
        var task = Task("SwapTemp", "void", ("array", "int[]"));
        var code = """
            public static void SwapTemp(int[] array)
            {
                int i = 0;
                int j = 1;
                int t = array[i];
                array[i] = array[j];
                array[j] = t;
            }
            """;

        AssertEquivalent(task, code, "[[4,9]]");

        var (run, compile) = CompileAndRun(task, code, "[[4,9]]", InstrumentationLevel.Full, trace: true);
        Assert.True(compile.Success);
        Assert.Equal("[9,4]", run.ResultJson);
        Assert.NotNull(run.Trace);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.Swap);
        Assert.True(run.Stats!.Swaps >= 1);
    }

    [Fact]
    public void TupleSwap_SemanticsPreserved()
    {
        var task = Task("SwapTuple", "void", ("array", "int[]"));
        var code = """
            public static void SwapTuple(int[] array)
            {
                int i = 0;
                int j = 1;
                (array[i], array[j]) = (array[j], array[i]);
            }
            """;

        AssertEquivalent(task, code, "[[4,9]]");

        var (run, _) = CompileAndRun(task, code, "[[4,9]]", InstrumentationLevel.Full);
        Assert.Equal("[9,4]", run.ResultJson); // семантика важнее, чем Swap-событие
    }

    // ---------- 10. Вложенные вызовы методов ----------

    [Fact]
    public void NestedMethodCalls_SemanticsPreserved()
    {
        var task = Task("Helper", "int", ("array", "int[]"));
        var code = """
            public static int Helper(int[] array)
            {
                return Max(array[0], Max(array[1], array[2]));
            }

            public static int Max(int a, int b)
            {
                if (a > b) return a;
                return b;
            }
            """;

        AssertEquivalent(task, code, "[[5,3,8]]");

        var (run, _) = CompileAndRun(task, code, "[[5,3,8]]", InstrumentationLevel.Full);
        Assert.Equal("8", run.ResultJson);
    }

    // ---------- 11. Рекурсия ----------

    [Fact]
    public void Recursion_CorrectResultAndDepth()
    {
        var task = Task("Fact", "int", ("n", "int"));
        var code = """
            public static int Fact(int n)
            {
                if (n <= 1) return 1;
                return n * Fact(n - 1);
            }
            """;

        AssertEquivalent(task, code, "[5]");

        var (run, compile) = CompileAndRun(task, code, "[5]", InstrumentationLevel.Full, trace: true);
        Assert.True(compile.Success);
        Assert.Equal("120", run.ResultJson);
        Assert.NotNull(run.Stats);
        Assert.True(run.Stats.MaxDepth >= 5, $"Глубина рекурсии {run.Stats.MaxDepth} < 5");
    }

    // ---------- 12. Одинаковые имена в разных областях ----------

    [Fact]
    public void SameNameDifferentScopes_SemanticsPreserved()
    {
        var task = Task("Scopes", "int", ("array", "int[]"));
        var code = """
            public static int Scopes(int[] array)
            {
                int s = 0;
                for (int i = 0; i < array.Length; i++)
                {
                    int x = array[i];
                    s = s + x;
                }
                for (int i = 0; i < array.Length; i++)
                {
                    int x = array[i];
                    s = s + x;
                }
                return s;
            }
            """;

        AssertEquivalent(task, code, "[[1,2,3]]");

        var (run, _) = CompileAndRun(task, code, "[[1,2,3]]", InstrumentationLevel.Full);
        Assert.Equal("12", run.ResultJson);
    }

    // ---------- 13. Выход за границы массива ----------

    [Fact]
    public void OutOfBounds_RuntimeErrorBoth()
    {
        var task = Task("OOB", "int", ("array", "int[]"));
        var code = """
            public static int OOB(int[] array)
            {
                return array[array.Length];
            }
            """;

        var (noneRun, noneCompile) = CompileAndRun(task, code, "[[1,2,3]]", InstrumentationLevel.None);
        var (fullRun, fullCompile) = CompileAndRun(task, code, "[[1,2,3]]", InstrumentationLevel.Full);

        Assert.True(noneCompile.Success);
        Assert.True(fullCompile.Success);
        Assert.Equal(ExecutionStatus.RuntimeError, noneRun.Status);
        Assert.Equal(ExecutionStatus.RuntimeError, fullRun.Status);
        Assert.False(string.IsNullOrWhiteSpace(fullRun.ExceptionMessage));
    }

    // ---------- 14. Целочисленное переполнение (unchecked) ----------

    [Fact]
    public void IntegerOverflow_SemanticsPreserved()
    {
        var task = Task("Overflow", "int", ("a", "int"), ("b", "int"));
        var code = """
            public static int Overflow(int a, int b)
            {
                return a + b;
            }
            """;

        AssertEquivalent(task, code, "[2147483647,1]");

        var (run, _) = CompileAndRun(task, code, "[2147483647,1]", InstrumentationLevel.Full);
        Assert.Equal("-2147483648", run.ResultJson); // int.MinValue
    }

    // ---------- Сопоставление строк трассировки ----------

    [Fact]
    public void TraceLineNumbers_MatchStudentCode()
    {
        var task = Task("Probe", "int", ("array", "int[]"), ("target", "int"));
        var code = """
            public static int Probe(int[] array, int target)
            {
                int first = array[0];
                if (first == target)
                {
                    return first;
                }
                return -1;
            }
            """;

        // Строки в студенческом коде: method=1, array[0]=3, if=4, return=6.
        var (run, compile) = CompileAndRun(task, code, "[[7],7]", InstrumentationLevel.Full, trace: true);
        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(ExecutionStatus.Accepted, run.Status);
        Assert.NotNull(run.Trace);

        Assert.Contains(run.Trace, e => e.Type == TraceEventType.MethodEnter && e.Line == 1);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.ArrayRead && e.Line == 3);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.Compare && e.Line == 4);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.Branch && e.Line == 4);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.Return && e.Line == 6);
    }

    // ---------- Отклонение неподдерживаемых конструкций ----------

    private static void AssertRejected(string code, string keyword, string returnType = "int", params (string Name, string Type)[] parameters)
    {
        var task = Task("Foo", returnType, parameters);
        var result = Compiler.Compile(task, code);
        bool rejected = !result.Success && result.Diagnostics.Any(d => d.Message.Contains(keyword, StringComparison.OrdinalIgnoreCase));
        bool flagged = result.Violations.Any(v => v.Contains(keyword, StringComparison.OrdinalIgnoreCase));
        Assert.True(
            rejected || flagged,
            $"Конструкция «{keyword}» должна отклоняться ДО исполнения. Success={result.Success}, " +
            $"diagnostics=[{string.Join(" | ", result.Diagnostics.Select(d => d.Message))}], " +
            $"violations=[{string.Join(" | ", result.Violations)}]");
    }

    [Fact]
    public void Unsupported_Foreach_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { foreach (int x in array) { if (x == 1) return 1; } return 0; }",
            "foreach", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_Lambda_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { System.Func<int,int> f = x => x + 1; return f(1); }",
            "Лямбда", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_Linq_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { var q = from x in array select x; return 0; }",
            "LINQ", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_Var_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { var x = 1; return x; }",
            "var", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_Switch_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { switch (array.Length) { case 0: return 1; default: return 2; } }",
            "switch", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_TryCatch_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { try { return array[0]; } catch { return -1; } }",
            "try/catch", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_ArrayElementIncrement_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { array[0]++; return array[0]; }",
            "инкремент", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_List_IsRejected()
        => AssertRejected(
            "public static int Foo(int[] array) { System.Collections.Generic.List<int> l = new System.Collections.Generic.List<int>(); return 0; }",
            "List", "int", ("array", "int[]"));

    [Fact]
    public void Unsupported_ArraySort_IsFlagged()
    {
        var task = Task("Foo", "void", ("array", "int[]"));
        var result = Compiler.Compile(task, "public static void Foo(int[] array) { Array.Sort(array); }");
        Assert.True(result.Success);          // компилируется, но...
        Assert.NotEmpty(result.Violations);   // ...нарушение самостоятельности
        Assert.Contains(result.Violations, v => v.Contains("Sort"));
    }

    // ---------- Все эталонные решения компилируются ----------

    [Fact]
    public void Catalog_AllReferenceSolutions_Compile()
    {
        var tasks = AlgoLab.Data.Catalog.TaskCatalog.GetAll();
        Assert.Equal(15, tasks.Count);

        foreach (var t in tasks)
        {
            var none = Compiler.CompilePlain(t.ReferenceSolution, InstrumentationLevel.None);
            Assert.True(none.Success, $"{t.Slug} (None): {string.Join("; ", none.Diagnostics.Select(d => d.Message))}");

            var full = Compiler.CompilePlain(t.ReferenceSolution, InstrumentationLevel.Full);
            Assert.True(full.Success, $"{t.Slug} (Full): {string.Join("; ", full.Diagnostics.Select(d => d.Message))}");
        }
    }
}
