using System.Text.Json.Serialization;

namespace AlgoLab.Core.Execution;

/// <summary>Диагностика компиляции с привязкой к строке/столбцу исходного кода студента.</summary>
public sealed class CompileDiagnostic
{
    [JsonPropertyName("severity")] public string Severity { get; set; } = "Error";
    [JsonPropertyName("line")] public int Line { get; set; }
    [JsonPropertyName("column")] public int Column { get; set; }
    [JsonPropertyName("message")] public string Message { get; set; } = "";
    [JsonPropertyName("code")] public string Code { get; set; } = "";
    [JsonPropertyName("isError")] public bool IsError { get; set; } = true;
}
