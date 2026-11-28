using System.Text.Json.Serialization;
using AlgoLab.Core.Tasks;

namespace AlgoLab.Core.Contracts;

/// <summary>Состояние ячейки «студент × задача» на панели преподавателя.</summary>
public enum CellStatus
{
    NotStarted,
    InProgress,
    HasErrors,
    Solved,
}

/// <summary>Задача, отдаваемая клиенту (без эталонного решения и скрытых тестов).</summary>
public sealed class ProblemView
{
    [JsonPropertyName("slug")] public string Slug { get; set; } = "";
    [JsonPropertyName("order")] public int Order { get; set; }
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("level")] public ProblemLevel Level { get; set; }
    [JsonPropertyName("levelDisplay")] public string LevelDisplay { get; set; } = "";
    [JsonPropertyName("category")] public ProblemCategory Category { get; set; }
    [JsonPropertyName("categoryDisplay")] public string CategoryDisplay { get; set; } = "";
    [JsonPropertyName("description")] public string Description { get; set; } = "";
    [JsonPropertyName("formalStatement")] public string FormalStatement { get; set; } = "";
    [JsonPropertyName("inputFormat")] public string InputFormat { get; set; } = "";
    [JsonPropertyName("outputFormat")] public string OutputFormat { get; set; } = "";
    [JsonPropertyName("constraints")] public string Constraints { get; set; } = "";
    [JsonPropertyName("examples")] public string Examples { get; set; } = "";
    [JsonPropertyName("methodSignature")] public string MethodSignature { get; set; } = "";
    [JsonPropertyName("methodName")] public string MethodName { get; set; } = "";
    [JsonPropertyName("returnType")] public string ReturnType { get; set; } = "void";
    [JsonPropertyName("parameters")] public List<MethodParameter> Parameters { get; set; } = new();
    [JsonPropertyName("starterCode")] public string StarterCode { get; set; } = "";
    [JsonPropertyName("complexity")] public string? Complexity { get; set; }
    [JsonPropertyName("hints")] public List<string> Hints { get; set; } = new();
    [JsonPropertyName("visualization")] public string Visualization { get; set; } = "{}";
    [JsonPropertyName("publicTests")] public List<PublicTestCase> PublicTests { get; set; } = new();
    /// <summary>Автосохранённый код студента (null, если ещё не писал).</summary>
    [JsonPropertyName("lastCode")] public string? LastCode { get; set; }
    [JsonPropertyName("status")] public CellStatus Status { get; set; }
}

/// <summary>Открытый тест (виден студенту с ожидаемым результатом).</summary>
public sealed class PublicTestCase
{
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("input")] public string Input { get; set; } = "";
    [JsonPropertyName("expected")] public string Expected { get; set; } = "";
}
