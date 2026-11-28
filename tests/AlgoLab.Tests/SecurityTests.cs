using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using AlgoLab.Compiler;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;
using AlgoLab.Execution;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace AlgoLab.Tests;

public sealed class SecurityApiFactory : WebApplicationFactory<AlgoLab.Web.Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"algolab-sec-{Guid.NewGuid():N}.db");
        builder.UseSetting("ConnectionStrings:Default", $"Data Source={dbPath}");
    }
}

public class SecurityTests : IClassFixture<SecurityApiFactory>
{
    private static readonly CSharpCompiler Compiler = new();
    private readonly SecurityApiFactory _factory;

    public SecurityTests(SecurityApiFactory factory) => _factory = factory;

    // ---------- инфраструктура запуска пользовательского кода ----------

    private static string RunnerDll => Path.Combine(AppContext.BaseDirectory, "AlgoLab.Runner.dll");

    private async Task<HttpClient> LoginStudent(string name = "Тестовый Студент")
    {
        var client = _factory.CreateClient();
        var resp = await client.PostAsJsonAsync("/api/auth/login", new { joinCode = "DEMO123", fullName = name });
        resp.EnsureSuccessStatusCode();
        return client;
    }

    private async Task<HttpClient> LoginTeacher()
    {
        var client = _factory.CreateClient();
        var resp = await client.PostAsJsonAsync("/api/auth/login", new { username = "teacher", password = "teacher123" });
        resp.EnsureSuccessStatusCode();
        return client;
    }

    private static TaskSeed SearchTask() => new()
    {
        Slug = "search",
        MethodName = "Search",
        ReturnType = "int",
        Parameters = new List<MethodParameter>
        {
            new() { Name = "array", Type = "int[]" },
            new() { Name = "target", Type = "int" },
        },
        MethodSignature = "public static int Search(int[] array, int target)",
        StarterCode = "public static int Search(int[] array, int target)\n{\n    return -1;\n}",
        ReferenceSolution = "public static int Search(int[] array, int target)\n{\n    return -1;\n}",
    };

    private static TaskSeed InPlaceIntArrayTask(string methodName) => new()
    {
        MethodName = methodName,
        ReturnType = "void",
        Parameters = new List<MethodParameter> { new() { Name = "array", Type = "int[]" } },
        MethodSignature = $"public static void {methodName}(int[] array)",
        StarterCode = $"public static void {methodName}(int[] array)\n{{\n}}",
        ReferenceSolution = $"public static void {methodName}(int[] array)\n{{\n}}",
    };

    private static TaskSeed IntArrayReturnTask(string methodName) => new()
    {
        MethodName = methodName,
        ReturnType = "int[]",
        Parameters = new List<MethodParameter>(),
        MethodSignature = $"public static int[] {methodName}()",
        StarterCode = $"public static int[] {methodName}()\n{{\n    return new int[0];\n}}",
        ReferenceSolution = $"public static int[] {methodName}()\n{{\n    return new int[0];\n}}",
    };

    private static (ExecutionResult Run, CompilationResult Compile) CompileAndRun(
        TaskSeed task, string code, string argsJson, bool trace = false, int timeoutMs = 5000,
        CompilerOptions? options = null, string? tempRoot = null)
    {
        options ??= new CompilerOptions();
        var compile = Compiler.Compile(task, code, options);
        if (!compile.Success)
            return (new ExecutionResult { Status = ExecutionStatus.CompilationError }, compile);

        var dir = Path.Combine(Path.GetTempPath(), "algolab-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            var dll = Path.Combine(dir, "solution.dll");
            File.WriteAllBytes(dll, compile.Assembly!);

            var runner = new CodeRunner(new ExecutionLimits { TimeoutMs = timeoutMs, TempRoot = tempRoot }, RunnerDll);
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

    private static readonly CompilerOptions CountersOnly = new()
    {
        Instrumentation = InstrumentationLevel.CountersOnly,
        RecordLines = false,
    };

    // ---------- 1. Белый список API (блокирует sandbox escape на этапе компиляции) ----------

    [Theory]
    [InlineData("public static int Search(int[] array, int target)\n{\n    return System.Environment.GetEnvironmentVariable(\"X\") == null ? 0 : 1;\n}\n", "System.Environment")]
    [InlineData("public static int Search(int[] array, int target)\n{\n    return System.IO.File.ReadAllText(\"c:/x\").Length;\n}\n", "System.IO.File")]
    [InlineData("public static int Search(int[] array, int target)\n{\n    System.Diagnostics.Process.Start(\"cmd\");\n    return 0;\n}\n", "System.Diagnostics.Process")]
    [InlineData("public static int Search(int[] array, int target)\n{\n    return new System.Net.Http.HttpClient().GetHashCode();\n}\n", "System.Net.Http")]
    public void ExternalApi_IsRejectedByWhitelist(string code, string forbidden)
    {
        var compile = Compiler.Compile(SearchTask(), code, new CompilerOptions
        {
            Instrumentation = InstrumentationLevel.CountersOnly,
            RecordLines = false,
        });
        Assert.False(compile.Success);
        Assert.Contains(compile.Violations, v => v.Contains(forbidden, StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void AllowedApi_MathAndArrays_StillCompiles()
    {
        const string code = "public static int Search(int[] array, int target)\n{\n    int lo = 0, hi = array.Length - 1;\n    while (lo <= hi)\n    {\n        int mid = lo + (hi - lo) / 2;\n        if (array[mid] == target) return mid;\n        if (array[mid] < target) lo = mid + 1;\n        else hi = mid - 1;\n    }\n    return Math.Max(-1, -1);\n}\n";
        var compile = Compiler.Compile(SearchTask(), code);
        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
    }

    // ---------- 2. Ограничение размера выводимых данных ----------

    [Fact]
    public void HugeArrayResult_IsRejectedByOutputLimit()
    {
        var task = IntArrayReturnTask("Huge");
        const string code = "public static int[] Huge()\n{\n    int[] a = new int[10000000];\n    return a;\n}\n";
        var (run, compile) = CompileAndRun(task, code, "[]", options: CountersOnly);

        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(ExecutionStatus.RuntimeError, run.Status);
        Assert.Contains("размер", run.StatusMessage);
        Assert.Null(run.ResultJson);
    }

    // ---------- 3. Очистка временных файлов ----------

    [Fact]
    public void TempDirectory_IsRemovedAfterNormalAndTimeoutRuns()
    {
        // Изолированный TempRoot — чтобы не пересекаться с параллельными тестами.
        var tempRoot = Path.Combine(Path.GetTempPath(), "algolab-sec-" + Guid.NewGuid().ToString("N"));
        try
        {
            var ok = CompileAndRun(SearchTask(),
                "public static int Search(int[] array, int target)\n{\n    return -1;\n}\n",
                "[[1,2,3],3]", options: CountersOnly, tempRoot: tempRoot);
            Assert.Equal(ExecutionStatus.Accepted, ok.Run.Status);

            var tle = CompileAndRun(SearchTask(),
                "public static int Search(int[] array, int target)\n{\n    while (true) { }\n}\n",
                "[[1,2,3],3]", timeoutMs: 1000, options: CountersOnly, tempRoot: tempRoot);
            Assert.Equal(ExecutionStatus.TimeLimitExceeded, tle.Run.Status);

            var runsDir = Path.Combine(tempRoot, "algolab-runs");
            if (Directory.Exists(runsDir))
                Assert.Empty(Directory.GetDirectories(runsDir));
        }
        finally
        {
            try { Directory.Delete(tempRoot, recursive: true); } catch { /* игнор */ }
        }
    }

    // ---------- 4. Лимиты исполнения ----------

    [Fact]
    public void InfiniteLoop_ReturnsTimeLimitExceeded()
    {
        var (run, compile) = CompileAndRun(SearchTask(),
            "public static int Search(int[] array, int target)\n{\n    while (true) { }\n}\n",
            "[[1,2,3],3]", timeoutMs: 1500, options: CountersOnly);

        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(ExecutionStatus.TimeLimitExceeded, run.Status);
    }

    [Fact]
    public void DeepRecursion_ReturnsRuntimeErrorWithDepthMessage()
    {
        // Реальный check-путь использует CountersOnly (без журнала событий),
        // но лимит глубины рекурсии обязан срабатывать и там.
        var task = new TaskSeed
        {
            MethodName = "Count",
            ReturnType = "int",
            Parameters = new List<MethodParameter> { new() { Name = "n", Type = "int" } },
            MethodSignature = "public static int Count(int n)",
            StarterCode = "public static int Count(int n)\n{\n    return 0;\n}",
            ReferenceSolution = "public static int Count(int n)\n{\n    return 0;\n}",
        };
        const string code = "public static int Count(int n)\n{\n    if (n == 0) return 0;\n    return 1 + Count(n - 1);\n}\n";

        var (run, compile) = CompileAndRun(task, code, "[100000]", options: CountersOnly);

        Assert.True(compile.Success, string.Join("; ", compile.Diagnostics.Select(d => d.Message)));
        Assert.Equal(ExecutionStatus.RuntimeError, run.Status);
        Assert.Contains("рекурсии", run.StatusMessage);
    }

    // ---------- 5. Авторизация и роли ----------

    [Fact]
    public async Task Unauthenticated_Problems_Returns401()
    {
        var client = _factory.CreateClient();
        var resp = await client.GetAsync("/api/problems");
        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
    }

    [Fact]
    public async Task Student_CannotAccessTeacherDashboard()
    {
        var client = await LoginStudent();
        var resp = await client.GetAsync("/api/teacher/dashboard");
        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
    }

    [Fact]
    public async Task Teacher_CanAccessDashboard()
    {
        var client = await LoginTeacher();
        var resp = await client.GetAsync("/api/teacher/dashboard");
        resp.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Student_CanAccessProblems()
    {
        var client = await LoginStudent();
        var resp = await client.GetAsync("/api/problems");
        resp.EnsureSuccessStatusCode();
    }

    // ---------- 6. Утечка скрытых тестов и эталонов ----------

    [Fact]
    public async Task ProblemDetail_DoesNotLeakReferenceOrHiddenTests()
    {
        var client = await LoginStudent();
        var body = await client.GetStringAsync("/api/problems/linear-search");

        // Ключ эталонного решения отсутствует в сериализованном ответе.
        Assert.DoesNotContain("ReferenceSolution", body, StringComparison.OrdinalIgnoreCase);

        using var doc = JsonDocument.Parse(body);
        var root = doc.RootElement;

        // Полный список тестов (включая скрытые) не отдаётся клиенту.
        Assert.False(root.TryGetProperty("tests", out _));

        var publicTests = root.GetProperty("publicTests");
        var seed = AlgoLab.Data.Catalog.TaskCatalog.GetAll().First(t => t.Slug == "linear-search");
        var publicNames = seed.Tests.Where(t => t.IsPublic).Select(t => t.Name).ToHashSet();
        var hiddenNames = seed.Tests.Where(t => !t.IsPublic).Select(t => t.Name).ToHashSet();

        var seen = new List<string>();
        foreach (var el in publicTests.EnumerateArray())
        {
            var name = el.GetProperty("name").GetString()!;
            seen.Add(name);
            Assert.Contains(name, publicNames);
            Assert.DoesNotContain(name, hiddenNames);
        }
        Assert.Equal(publicNames.Count, seen.Count);
    }

    // ---------- 7. Content-Type ответов API ----------

    [Fact]
    public async Task Api_ReturnsJsonContentType()
    {
        var client = await LoginStudent();
        var resp = await client.GetAsync("/api/problems");
        resp.EnsureSuccessStatusCode();
        Assert.Contains("application/json", resp.Content.Headers.ContentType?.ToString());
    }

    [Fact]
    public async Task UnauthorizedResponse_IsNotHtml()
    {
        var client = _factory.CreateClient();
        var resp = await client.GetAsync("/api/problems");
        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
        var contentType = resp.Content.Headers.ContentType?.ToString();
        Assert.False(contentType?.Contains("text/html") ?? false);
    }
}
