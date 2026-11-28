using System.Text.Json.Serialization;
using AlgoLab.Core.Execution;

namespace AlgoLab.Core.Contracts;

/// <summary>Данные панели преподавателя.</summary>
public sealed class DashboardView
{
    [JsonPropertyName("studentCount")] public int StudentCount { get; set; }
    [JsonPropertyName("solvedCount")] public int SolvedCount { get; set; }
    [JsonPropertyName("acceptedCount")] public int AcceptedCount { get; set; }
    [JsonPropertyName("errorCount")] public int ErrorCount { get; set; }
    [JsonPropertyName("ratingEnabled")] public bool RatingEnabled { get; set; } = true;
    [JsonPropertyName("problems")] public List<ProblemCell> Problems { get; set; } = new();
    [JsonPropertyName("rows")] public List<StudentRow> Rows { get; set; } = new();
}

public sealed class ProblemCell
{
    [JsonPropertyName("slug")] public string Slug { get; set; } = "";
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("order")] public int Order { get; set; }
}

public sealed class StudentRow
{
    [JsonPropertyName("studentId")] public int StudentId { get; set; }
    [JsonPropertyName("studentName")] public string StudentName { get; set; } = "";
    [JsonPropertyName("cells")] public List<Cell> Cells { get; set; } = new();
}

public sealed class Cell
{
    [JsonPropertyName("slug")] public string Slug { get; set; } = "";
    [JsonPropertyName("status")] public CellStatus Status { get; set; }
    [JsonPropertyName("attempts")] public int Attempts { get; set; }
    [JsonPropertyName("score")] public int? Score { get; set; }
    [JsonPropertyName("lastSubmissionId")] public int? LastSubmissionId { get; set; }
}

/// <summary>Полная информация о попытке (для просмотра преподавателем).</summary>
public sealed class SubmissionView
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("studentName")] public string StudentName { get; set; } = "";
    [JsonPropertyName("problemSlug")] public string ProblemSlug { get; set; } = "";
    [JsonPropertyName("problemTitle")] public string ProblemTitle { get; set; } = "";
    [JsonPropertyName("code")] public string Code { get; set; } = "";
    [JsonPropertyName("status")] public ExecutionStatus Status { get; set; }
    [JsonPropertyName("statusMessage")] public string StatusMessage { get; set; } = "";
    [JsonPropertyName("reportJson")] public string ReportJson { get; set; } = "{}";
    [JsonPropertyName("traceJson")] public string? TraceJson { get; set; }
    [JsonPropertyName("needsReview")] public bool NeedsReview { get; set; }
    [JsonPropertyName("needsOralDefense")] public bool NeedsOralDefense { get; set; }
    [JsonPropertyName("createdAt")] public DateTime CreatedAt { get; set; }
}
