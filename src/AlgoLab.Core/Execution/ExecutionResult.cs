using System.Text.Json.Serialization;
using AlgoLab.Core.Tracing;

namespace AlgoLab.Core.Execution;

/// <summary>Результат исполнения пользовательского решения.</summary>
public sealed class ExecutionResult
{
    [JsonPropertyName("status")] public ExecutionStatus Status { get; set; } = ExecutionStatus.InternalError;
    [JsonPropertyName("statusMessage")] public string StatusMessage { get; set; } = "";

    /// <summary>Консольный вывод (не используется в текущем подмножестве, зарезервировано).</summary>
    [JsonPropertyName("output")] public string Output { get; set; } = "";

    /// <summary>Возвращённое значение (JSON-представление).</summary>
    [JsonPropertyName("resultJson")] public string? ResultJson { get; set; }

    /// <summary>Журнал событий трассировки (только при включённой трассировке).</summary>
    [JsonPropertyName("trace")] public List<TraceEvent>? Trace { get; set; }

    /// <summary>Показатели эффективности.</summary>
    [JsonPropertyName("stats")] public TraceStats? Stats { get; set; }

    [JsonPropertyName("timeMs")] public long TimeMs { get; set; }
    [JsonPropertyName("exceptionType")] public string? ExceptionType { get; set; }
    [JsonPropertyName("exceptionMessage")] public string? ExceptionMessage { get; set; }
    [JsonPropertyName("exceptionLine")] public int? ExceptionLine { get; set; }

    /// <summary>Обрезана ли трасса по лимиту событий.</summary>
    [JsonPropertyName("traceTruncated")] public bool TraceTruncated { get; set; }
}
