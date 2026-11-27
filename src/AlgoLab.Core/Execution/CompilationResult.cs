using System.Text.Json.Serialization;

namespace AlgoLab.Core.Execution;

/// <summary>Результат компиляции и инструментирования пользовательского кода.</summary>
public sealed class CompilationResult
{
    [JsonPropertyName("success")] public bool Success { get; set; }
    [JsonPropertyName("diagnostics")] public List<CompileDiagnostic> Diagnostics { get; set; } = new();

    /// <summary>Скомпилированная (и инструментированная) сборка в памяти.</summary>
    [JsonIgnore] public byte[]? Assembly { get; set; }

    /// <summary>Инструментированный исходный код (для диагностики; не передаётся клиенту).</summary>
    [JsonIgnore] public string? InstrumentedCode { get; set; }

    /// <summary>Нарушения ограничений самостоятельности (запрещённые символы/конструкции).</summary>
    [JsonPropertyName("violations")] public List<string> Violations { get; set; } = new();
}
