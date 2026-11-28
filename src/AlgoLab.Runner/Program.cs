using System.Diagnostics;
using System.Reflection;
using System.Text.Json;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tracing;

// Изолированный исполнитель пользовательского кода.
// Работает в отдельном процессе без доступа к БД, сети и секретам веб-приложения.
// Получает только путь к манифесту; результат печатает в stdout как JSON.

if (args.Length < 1)
{
    Console.Error.WriteLine("Требуется путь к файлу манифеста.");
    return 2;
}

var manifestPath = args[0];
RunManifest manifest;
try
{
    manifest = JsonSerializer.Deserialize<RunManifest>(File.ReadAllText(manifestPath))
        ?? throw new InvalidDataException("Пустой манифест.");
}
catch (Exception ex)
{
    Console.WriteLine(JsonSerializer.Serialize(new ExecutionResult
    {
        Status = ExecutionStatus.InternalError,
        StatusMessage = "Не удалось прочитать манифест: " + ex.Message,
    }));
    return 1;
}

Tracer.Reset();
Tracer.Enabled = manifest.TraceEnabled;
Tracer.MaxDepth = manifest.MaxDepth;
Tracer.MaxEvents = manifest.MaxEvents;
Tracer.SnapshotInterval = manifest.SnapshotInterval;

var result = new ExecutionResult();
var sw = Stopwatch.StartNew();

// Сторожевой поток: контроль объёма памяти (кооперативная отмена).
CancellationTokenSource? cts = null;
if (manifest.MemoryLimitBytes > 0)
{
    cts = new CancellationTokenSource();
    var limit = manifest.MemoryLimitBytes;
    var watchdog = new Thread(() =>
    {
        while (!cts.IsCancellationRequested)
        {
            try
            {
                if (Process.GetCurrentProcess().WorkingSet64 > limit)
                {
                    Tracer.AbortRequested = true;
                    break;
                }
            }
            catch { break; }
            Thread.Sleep(25);
        }
    });
    watchdog.IsBackground = true;
    watchdog.Start();
}

try
{
    var assembly = Assembly.LoadFrom(manifest.SolutionPath);
    var type = assembly.GetType(manifest.TypeName)
        ?? throw new InvalidOperationException($"Тип «{manifest.TypeName}» не найден.");
    var method = type.GetMethod(manifest.MethodName, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static)
        ?? throw new InvalidOperationException($"Метод «{manifest.MethodName}» не найден.");

    var argsArr = ArgMapper.MapArgs(manifest.ArgsJson, manifest.ParameterTypes);
    var ret = method.Invoke(null, argsArr);

    result.Status = ExecutionStatus.Accepted;
    result.StatusMessage = "Решение принято";
    if (method.ReturnType == typeof(void))
    {
        // Для void-метода результатом считается итоговое состояние первого int[]-аргумента.
        var arrArg = argsArr.FirstOrDefault(a => a is int[]);
        result.ResultJson = arrArg is int[] arr ? ArgMapper.Jsonify(arr) : "null";
    }
    else if (ret is int[] bigArray && (long)bigArray.Length * 12 > MaxOutputChars(manifest))
    {
        // Защита от патологически большого массива ещё до сериализации.
        result.Status = ExecutionStatus.RuntimeError;
        result.StatusMessage = "Результат исполнения превышает допустимый размер вывода.";
        result.ResultJson = null;
    }
    else
    {
        result.ResultJson = ArgMapper.Jsonify(ret);
    }
}
catch (TargetInvocationException tie)
{
    HandleException(tie.InnerException ?? tie, result);
}
catch (Exception ex)
{
    HandleException(ex, result);
}
finally
{
    cts?.Cancel();
    sw.Stop();
}

result.TimeMs = sw.ElapsedMilliseconds;
result.Trace = manifest.TraceEnabled ? Tracer.Drain().ToList() : null;
result.Stats = Tracer.GetStats();
result.TraceTruncated = Tracer.Truncated;

var json = SerializeBounded(result, MaxOutputChars(manifest));
Console.WriteLine(json);
if (!string.IsNullOrEmpty(manifest.OutputPath))
{
    try { File.WriteAllText(manifest.OutputPath, json); }
    catch { /* не критично */ }
}
return 0;

// Ограничение размера вывода (~1 МБ): если сериализованный результат слишком велик,
// вместо него возвращается компактная ошибка.
static string SerializeBounded(ExecutionResult result, int maxChars)
{
    var json = JsonSerializer.Serialize(result);
    if (maxChars <= 0 || json.Length <= maxChars)
        return json;

    var bounded = new ExecutionResult
    {
        Status = ExecutionStatus.RuntimeError,
        StatusMessage = "Результат исполнения превышает допустимый размер вывода.",
        TimeMs = result.TimeMs,
        TraceTruncated = true,
    };
    return JsonSerializer.Serialize(bounded);
}

static int MaxOutputChars(RunManifest m) =>
    m.MaxOutputBytes > 0 ? (int)Math.Min(int.MaxValue, m.MaxOutputBytes) : 1_048_576;

static void HandleException(Exception ex, ExecutionResult result)
{
    result.ExceptionType = ex.GetType().Name;
    result.ExceptionMessage = ex.Message;

    switch (ex)
    {
        case ExecutionAbortedException ab when ab.Message.Contains("рекурсии"):
            result.Status = ExecutionStatus.RuntimeError;
            result.StatusMessage = "Превышена максимальная глубина рекурсии.";
            break;
        case ExecutionAbortedException:
            result.Status = ExecutionStatus.MemoryLimitExceeded;
            result.StatusMessage = "Превышен лимит ресурсов исполнения (время/память).";
            break;
        case TimeoutException:
            result.Status = ExecutionStatus.TimeLimitExceeded;
            result.StatusMessage = "Превышено время исполнения.";
            break;
        case OutOfMemoryException:
            result.Status = ExecutionStatus.MemoryLimitExceeded;
            result.StatusMessage = "Превышен объём памяти.";
            break;
        default:
            result.Status = ExecutionStatus.RuntimeError;
            result.StatusMessage = "Ошибка выполнения: " + ex.Message;
            break;
    }

    // Пытаемся определить строку, на которой произошла ошибка, по последнему событию.
    var line = Tracer.Drain().LastOrDefault()?.Line;
    if (line is > 0)
        result.ExceptionLine = line;
}
