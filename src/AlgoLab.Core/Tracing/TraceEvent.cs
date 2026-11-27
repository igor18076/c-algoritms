using System.Text.Json.Serialization;

namespace AlgoLab.Core.Tracing;

/// <summary>
/// Унифицированная модель события трассировки.
/// Содержит порядковый номер, тип операции, номер строки, состояние массива
/// (изменённые индексы и/или контрольный снимок), значения переменных и глубину вызова.
/// </summary>
public sealed class TraceEvent
{
    [JsonPropertyName("seq")] public int Seq { get; set; }
    [JsonPropertyName("type")] public TraceEventType Type { get; set; }
    [JsonPropertyName("line")] public int Line { get; set; }
    [JsonPropertyName("depth")] public int Depth { get; set; }
    [JsonPropertyName("method")] public string? Method { get; set; }

    // Операции с массивом
    [JsonPropertyName("array")] public string? Array { get; set; }
    [JsonPropertyName("index")] public int? Index { get; set; }
    [JsonPropertyName("value")] public int? Value { get; set; }
    [JsonPropertyName("oldValue")] public int? OldValue { get; set; }
    [JsonPropertyName("newValue")] public int? NewValue { get; set; }

    // Перестановка
    [JsonPropertyName("indexA")] public int? IndexA { get; set; }
    [JsonPropertyName("indexB")] public int? IndexB { get; set; }
    [JsonPropertyName("valueA")] public int? ValueA { get; set; }
    [JsonPropertyName("valueB")] public int? ValueB { get; set; }

    // Сравнение / условие
    [JsonPropertyName("left")] public int? Left { get; set; }
    [JsonPropertyName("right")] public int? Right { get; set; }
    [JsonPropertyName("op")] public string? Op { get; set; }
    [JsonPropertyName("result")] public bool? Result { get; set; }

    // Переменная / возврат
    [JsonPropertyName("name")] public string? Name { get; set; }
    [JsonPropertyName("varType")] public string? VarType { get; set; }
    [JsonPropertyName("stringValue")] public string? StringValue { get; set; }

    // Цикл
    [JsonPropertyName("loopLine")] public int? LoopLine { get; set; }
    [JsonPropertyName("iteration")] public int? Iteration { get; set; }

    // Снимок состояния массива
    [JsonPropertyName("snapshot")] public int[]? Snapshot { get; set; }

    // Исключение
    [JsonPropertyName("message")] public string? Message { get; set; }
    [JsonPropertyName("exceptionType")] public string? ExceptionType { get; set; }
}
