using System.Text.Json;
using AlgoLab.Compiler;
using AlgoLab.Core.Contracts;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;

namespace AlgoLab.Execution;

/// <summary>Режим сравнения алгоритмов: запуск нескольких решений на одинаковых входных данных разных размеров.</summary>
public sealed class BenchmarkRunner
{
    private readonly CSharpCompiler _compiler = new();
    private readonly ConcurrentRunner _runner;

    public BenchmarkRunner(ExecutionLimits limits, string runnerDll)
    {
        _runner = new ConcurrentRunner(limits, runnerDll);
    }

    public async Task<BenchmarkReport> RunAsync(TaskSeed task, List<string> codes, List<int> sizes, CancellationToken ct = default)
    {
        var report = new BenchmarkReport { Sizes = sizes };
        int idx = 0;
        foreach (var code in codes)
        {
            idx++;
            var compile = _compiler.Compile(task, code, new CompilerOptions
            {
                Instrumentation = InstrumentationLevel.CountersOnly,
                RecordLines = false,
                EnforceIndependence = false,
            });
            if (!compile.Success)
            {
                report.Series.Add(new BenchmarkSeries { Label = $"Решение {idx}", GrowthClass = "—", Points = new() });
                continue;
            }

            var dir = Path.Combine(Path.GetTempPath(), $"algolab-bench-{Guid.NewGuid():N}");
            Directory.CreateDirectory(dir);
            try
            {
                var dll = Path.Combine(dir, "solution.dll");
                File.WriteAllBytes(dll, compile.Assembly!);

                var points = new List<BenchmarkPoint>();
                foreach (var size in sizes)
                {
                    var input = MakeInput(task, size);
                    var manifest = new RunManifest
                    {
                        SolutionPath = dll,
                        MethodName = task.MethodName,
                        ParameterTypes = task.Parameters.Select(p => p.Type).ToList(),
                        ArgsJson = input,
                        TraceEnabled = false,
                        RecordLines = false,
                    };
                    var run = await _runner.RunAsync(manifest, ct);
                    var point = new BenchmarkPoint
                    {
                        Size = size,
                        TimeMs = run.TimeMs,
                    };
                    if (run.Stats is not null)
                    {
                        point.Comparisons = run.Stats.Comparisons;
                        point.ArrayReads = run.Stats.ArrayReads;
                        point.ArrayWrites = run.Stats.ArrayWrites;
                        point.Swaps = run.Stats.Swaps;
                    }
                    points.Add(point);
                }

                var samples = points
                    .Where(p => p.Size > 0)
                    .Select(p => (p.Size, p.Comparisons))
                    .ToList();
                report.Series.Add(new BenchmarkSeries
                {
                    Label = $"Решение {idx}",
                    GrowthClass = ComplexityAnalyzer.EstimateGrowthClass(samples),
                    Points = points,
                });
            }
            finally
            {
                try { Directory.Delete(dir, recursive: true); } catch { /* игнор */ }
            }
        }
        return report;
    }

    private static string MakeInput(TaskSeed task, int size)
    {
        var rand = new Random(12345);
        var arr = new int[size];
        for (int i = 0; i < size; i++) arr[i] = rand.Next(-size, size + 1);

        bool isSearch = task.Category == ProblemCategory.Search;
        if (isSearch)
        {
            Array.Sort(arr);
            int target = arr[size / 2];
            return JsonSerializer.Serialize(new object[] { arr, target });
        }

        // Сортировки и разворот — один массив.
        return JsonSerializer.Serialize(new object[] { arr });
    }
}
