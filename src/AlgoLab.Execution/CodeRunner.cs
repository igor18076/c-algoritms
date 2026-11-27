using System.Diagnostics;
using System.Text.Json;
using AlgoLab.Core.Execution;

namespace AlgoLab.Execution;

/// <summary>
/// Запускает скомпилированную сборку пользовательского решения в отдельном процессе Runner
/// с жёстким лимитом времени. Результат читается из файла, записанного Runner'ом.
/// </summary>
public sealed class CodeRunner
{
    private readonly ExecutionLimits _limits;
    private readonly string _runnerDll;
    private readonly string _dotnetPath;

    public CodeRunner(ExecutionLimits limits, string runnerDll, string? dotnetPath = null)
    {
        _limits = limits;
        _runnerDll = runnerDll;
        _dotnetPath = dotnetPath ?? "dotnet";
    }

    public ExecutionResult Run(RunManifest manifest)
    {
        var dir = Path.Combine(Path.GetTempPath(), "algolab-runs", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            manifest.OutputPath = Path.Combine(dir, "result.json");
            manifest.MaxDepth = manifest.MaxDepth <= 0 ? _limits.MaxDepth : manifest.MaxDepth;
            manifest.MaxEvents = manifest.MaxEvents <= 0 ? _limits.MaxEvents : manifest.MaxEvents;
            manifest.SnapshotInterval = manifest.SnapshotInterval <= 0 ? _limits.SnapshotInterval : manifest.SnapshotInterval;
            manifest.MemoryLimitBytes = manifest.MemoryLimitBytes <= 0 ? _limits.MemoryLimitBytes : manifest.MemoryLimitBytes;

            var manifestPath = Path.Combine(dir, "manifest.json");
            File.WriteAllText(manifestPath, JsonSerializer.Serialize(manifest));

            var psi = new ProcessStartInfo
            {
                FileName = _dotnetPath,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = false,
                RedirectStandardError = false,
            };
            psi.ArgumentList.Add(_runnerDll);
            psi.ArgumentList.Add(manifestPath);

            using var proc = Process.Start(psi)
                ?? throw new InvalidOperationException("Не удалось запустить процесс исполнения.");

            if (!proc.WaitForExit(_limits.TimeoutMs))
            {
                try { proc.Kill(entireProcessTree: true); } catch { /* уже завершён */ }
                proc.WaitForExit();
                return new ExecutionResult
                {
                    Status = ExecutionStatus.TimeLimitExceeded,
                    StatusMessage = "Превышено время исполнения.",
                    TimeMs = _limits.TimeoutMs,
                };
            }

            if (File.Exists(manifest.OutputPath))
            {
                try
                {
                    var json = File.ReadAllText(manifest.OutputPath);
                    return JsonSerializer.Deserialize<ExecutionResult>(json)
                        ?? Error("Пустой результат исполнения.");
                }
                catch (Exception ex)
                {
                    return Error("Не удалось разобрать результат: " + ex.Message);
                }
            }

            return Error($"Процесс исполнения завершился аварийно (код {proc.ExitCode}). Возможна ошибка типа StackOverflow или иное фатальное завершение.");
        }
        finally
        {
            try { Directory.Delete(dir, recursive: true); } catch { /* временный каталог останется для ОС */ }
        }
    }

    private static ExecutionResult Error(string message) => new()
    {
        Status = ExecutionStatus.RuntimeError,
        StatusMessage = message,
    };
}
