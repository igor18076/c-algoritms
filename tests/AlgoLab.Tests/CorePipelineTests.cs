using AlgoLab.Compiler;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;
using AlgoLab.Core.Tracing;
using AlgoLab.Execution;

namespace AlgoLab.Tests;

public class CorePipelineTests
{
    private static readonly CSharpCompiler Compiler = new();

    private static TaskSeed SearchTask(string name) => new()
    {
        Slug = name.ToLower(),
        MethodName = name,
        ReturnType = "int",
        Parameters = new List<MethodParameter>
        {
            new() { Name = "array", Type = "int[]" },
            new() { Name = "target", Type = "int" },
        },
        MethodSignature = $"public static int {name}(int[] array, int target)",
        StarterCode = $"public static int {name}(int[] array, int target)\n{{\n    return -1;\n}}",
        ReferenceSolution = $"public static int {name}(int[] array, int target)\n{{\n    for (int i = 0; i < array.Length; i++)\n        if (array[i] == target) return i;\n    return -1;\n}}",
    };

    private static TaskSeed SortTask(string name) => new()
    {
        Slug = name.ToLower(),
        MethodName = name,
        ReturnType = "void",
        Parameters = new List<MethodParameter> { new() { Name = "array", Type = "int[]" } },
        MethodSignature = $"public static void {name}(int[] array)",
        StarterCode = $"public static void {name}(int[] array)\n{{\n}}",
        ReferenceSolution = BubbleSort,
    };

    private const string BubbleSort = """
        public static void BubbleSort(int[] array)
        {
            int n = array.Length;
            for (int i = 0; i < n - 1; i++)
            {
                for (int j = 0; j < n - i - 1; j++)
                {
                    if (array[j] > array[j + 1])
                    {
                        int temp = array[j];
                        array[j] = array[j + 1];
                        array[j + 1] = temp;
                    }
                }
            }
        }
        """;

    [Fact]
    public void LinearSearch_CompilesAndTraces()
    {
        var task = SearchTask("LinearSearch");
        var code = task.ReferenceSolution;

        var (run, compile) = CompileAndRun(task, code, "[[5,3,1,4],3]", trace: true);

        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(ExecutionStatus.Accepted, run.Status);
        Assert.Equal("1", run.ResultJson);
        Assert.NotNull(run.Trace);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.ArrayRead);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.Compare);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.LoopIteration);
        Assert.NotNull(run.Stats);
        Assert.True(run.Stats.Comparisons > 0);
    }

    [Fact]
    public void LinearSearch_WrongSolution_ReturnsMinusOne()
    {
        var task = SearchTask("LinearSearch");
        var code = "public static int LinearSearch(int[] array, int target)\n{\n    return -1;\n}\n";

        var (run, compile) = CompileAndRun(task, code, "[[5,3,1,4],3]", trace: true);

        Assert.True(compile.Success);
        Assert.Equal(ExecutionStatus.Accepted, run.Status);
        Assert.Equal("-1", run.ResultJson); // неверный, но реальный результат исполнения
    }

    [Fact]
    public void BinarySearch_CompilesAndCountsComparisons()
    {
        var task = SearchTask("BinarySearch");
        task.ReferenceSolution = """
            public static int BinarySearch(int[] array, int target)
            {
                int lo = 0, hi = array.Length - 1;
                while (lo <= hi)
                {
                    int mid = lo + (hi - lo) / 2;
                    if (array[mid] == target) return mid;
                    if (array[mid] < target) lo = mid + 1;
                    else hi = mid - 1;
                }
                return -1;
            }
            """;

        var (run, compile) = CompileAndRun(task, "public static int BinarySearch(int[] array, int target)\n{\n    int lo = 0, hi = array.Length - 1;\n    while (lo <= hi)\n    {\n        int mid = lo + (hi - lo) / 2;\n        if (array[mid] == target) return mid;\n        if (array[mid] < target) lo = mid + 1;\n        else hi = mid - 1;\n    }\n    return -1;\n}\n", "[[1,3,5,7,9],5]", trace: true);

        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(ExecutionStatus.Accepted, run.Status);
        Assert.Equal("2", run.ResultJson);
        Assert.NotNull(run.Stats);
        Assert.True(run.Stats.Comparisons >= 1);
    }

    [Fact]
    public void BubbleSort_SortsAndEmitsSwapEvents()
    {
        var task = SortTask("BubbleSort");
        var (run, compile) = CompileAndRun(task, BubbleSort, "[[4,2,5,1,3]]", trace: true);

        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(ExecutionStatus.Accepted, run.Status);
        Assert.Equal("[1,2,3,4,5]", run.ResultJson);
        Assert.NotNull(run.Trace);
        Assert.Contains(run.Trace, e => e.Type == TraceEventType.Swap);
        Assert.True(run.Stats!.Swaps >= 1);
    }

    [Fact]
    public void BannedArraySort_IsFlagged()
    {
        var task = SortTask("BubbleSort");
        var code = "public static void BubbleSort(int[] array)\n{\n    Array.Sort(array);\n}\n";
        var result = Compiler.Compile(task, code);

        Assert.True(result.Success); // компилируется, но нарушение самостоятельности
        Assert.NotEmpty(result.Violations);
        Assert.Contains(result.Violations, v => v.Contains("Sort"));
    }

    [Fact]
    public void MissingMethod_ReportsError()
    {
        var task = SearchTask("LinearSearch");
        var result = Compiler.Compile(task, "public static int Other(int[] a, int t) { return -1; }");
        Assert.False(result.Success);
        Assert.Contains(result.Diagnostics, d => d.Code == "METHOD_MISSING");
    }

    [Fact]
    public void RuntimeError_IsCaptured()
    {
        var task = SearchTask("LinearSearch");
        var code = "public static int LinearSearch(int[] array, int target)\n{\n    int x = array[100];\n    return x;\n}\n";
        var (run, compile) = CompileAndRun(task, code, "[[1,2,3],3]", trace: true);
        Assert.True(compile.Success);
        Assert.Equal(ExecutionStatus.RuntimeError, run.Status);
        Assert.NotNull(run.ExceptionMessage);
    }

    [Fact]
    public void InfiniteLoop_IsKilledByTimeout()
    {
        var task = SearchTask("LinearSearch");
        var code = "public static int LinearSearch(int[] array, int target)\n{\n    while (true) { }\n}\n";
        var (run, compile) = CompileAndRun(task, code, "[[1,2,3],3]", trace: false, timeoutMs: 1500);
        Assert.True(compile.Success);
        Assert.Equal(ExecutionStatus.TimeLimitExceeded, run.Status);
    }

    private static (ExecutionResult Run, CompilationResult Compile) CompileAndRun(
        TaskSeed task, string code, string argsJson, bool trace, int timeoutMs = 5000)
    {
        var compile = Compiler.Compile(task, code);
        if (!compile.Success)
            return (new ExecutionResult { Status = ExecutionStatus.CompilationError }, compile);

        var dir = Path.Combine(Path.GetTempPath(), "algolab-test-" + Guid.NewGuid().ToString("N"));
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
            var run = runner.Run(manifest);
            return (run, compile);
        }
        finally
        {
            try { Directory.Delete(dir, recursive: true); } catch { /* игнор */ }
        }
    }
}
