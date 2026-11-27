using System.Text.Json.Serialization;

namespace AlgoLab.Core.Tasks;

/// <summary>
/// Полное описание алгоритмической задачи для каталога (раздел 4 ТЗ).
/// Используется как для сидирования БД, так и как контракт с клиентом
/// (за исключением эталонного решения и скрытых тестов, которые не передаются клиенту).
/// </summary>
public sealed class TaskSeed
{
    [JsonPropertyName("slug")] public string Slug { get; set; } = "";
    [JsonPropertyName("order")] public int Order { get; set; }
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("level")] public ProblemLevel Level { get; set; }
    [JsonPropertyName("category")] public ProblemCategory Category { get; set; }

    [JsonPropertyName("description")] public string Description { get; set; } = "";
    [JsonPropertyName("formalStatement")] public string FormalStatement { get; set; } = "";
    [JsonPropertyName("inputFormat")] public string InputFormat { get; set; } = "";
    [JsonPropertyName("outputFormat")] public string OutputFormat { get; set; } = "";
    [JsonPropertyName("constraints")] public string Constraints { get; set; } = "";
    [JsonPropertyName("examples")] public string Examples { get; set; } = "";

    /// <summary>Сигнатура метода для отображения, напр. "public static int BinarySearch(int[] array, int target)".</summary>
    [JsonPropertyName("methodSignature")] public string MethodSignature { get; set; } = "";

    [JsonPropertyName("methodName")] public string MethodName { get; set; } = "";
    [JsonPropertyName("returnType")] public string ReturnType { get; set; } = "void";
    [JsonPropertyName("parameters")] public List<MethodParameter> Parameters { get; set; } = new();

    /// <summary>Заготовка метода, которую видит студент.</summary>
    [JsonPropertyName("starterCode")] public string StarterCode { get; set; } = "";

    /// <summary>Требование к алгоритмической сложности (если применимо), напр. "O(log n)".</summary>
    [JsonPropertyName("complexity")] public string? Complexity { get; set; }

    /// <summary>Последовательно раскрываемые подсказки (не содержат готовых решений).</summary>
    [JsonPropertyName("hints")] public List<string> Hints { get; set; } = new();

    /// <summary>Настройки визуализации (JSON), напр. {"mode":"bars","arrayParam":"array"}.</summary>
    [JsonPropertyName("visualization")] public string Visualization { get; set; } = "{}";

    /// <summary>Эталонная реализация (НЕ передаётся студенту).</summary>
    [JsonPropertyName("referenceSolution")] public string ReferenceSolution { get; set; } = "";

    /// <summary>Набор тестов (скрытые не передаются клиенту).</summary>
    [JsonPropertyName("tests")] public List<TestCaseSeed> Tests { get; set; } = new();
}
