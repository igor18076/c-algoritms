using System.Text.Json.Serialization;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tracing;

namespace AlgoLab.Core.Contracts;

/// <summary>Результат проверки решения (submit/check).</summary>
public sealed class TestReport
{
    [JsonPropertyName("status")] public ExecutionStatus Status { get; set; } = ExecutionStatus.InternalError;
    [JsonPropertyName("statusMessage")] public string StatusMessage { get; set; } = "";
    [JsonPropertyName("compile")] public CompilationResult Compile { get; set; } = new();
    [JsonPropertyName("tests")] public List<TestCaseResult> Tests { get; set; } = new();
    [JsonPropertyName("score")] public ScoreResult? Score { get; set; }
    [JsonPropertyName("passedCount")] public int PassedCount { get; set; }
    [JsonPropertyName("totalCount")] public int TotalCount { get; set; }
    [JsonPropertyName("hiddenCount")] public int HiddenCount { get; set; }
}

/// <summary>Результат одного теста.</summary>
public sealed class TestCaseResult
{
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("isPublic")] public bool IsPublic { get; set; }
    [JsonPropertyName("category")] public string Category { get; set; } = "Normal";
    [JsonPropertyName("status")] public ExecutionStatus Status { get; set; }
    [JsonPropertyName("expected")] public string Expected { get; set; } = "";
    [JsonPropertyName("actual")] public string? Actual { get; set; }
    [JsonPropertyName("timeMs")] public long TimeMs { get; set; }
    [JsonPropertyName("stats")] public TraceStats? Stats { get; set; }
    [JsonPropertyName("error")] public string? Error { get; set; }
}

/// <summary>Автоматически вычисляемые баллы (читаемость — на ручную проверку).</summary>
public sealed class ScoreResult
{
    [JsonPropertyName("correctness")] public int Correctness { get; set; }
    [JsonPropertyName("algorithm")] public int Algorithm { get; set; }
    [JsonPropertyName("efficiency")] public int Efficiency { get; set; }
    /// <summary>Выставляется преподавателем вручную; null — не оценено.</summary>
    [JsonPropertyName("readability")] public int? Readability { get; set; }
    [JsonPropertyName("total")] public int Total { get; set; }
    [JsonPropertyName("maxTotal")] public int MaxTotal { get; set; } = 100;
    [JsonPropertyName("notes")] public List<string> Notes { get; set; } = new();
    /// <summary>Спорное решение — требует ручной проверки преподавателем.</summary>
    [JsonPropertyName("needsReview")] public bool NeedsReview { get; set; }
}
