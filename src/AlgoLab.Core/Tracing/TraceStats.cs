using System.Text.Json.Serialization;

namespace AlgoLab.Core.Tracing;

/// <summary>Достоверно измеряемые показатели эффективности решения (раздел 11 ТЗ).</summary>
public sealed class TraceStats
{
    [JsonPropertyName("comparisons")] public long Comparisons { get; set; }
    [JsonPropertyName("arrayReads")] public long ArrayReads { get; set; }
    [JsonPropertyName("arrayWrites")] public long ArrayWrites { get; set; }
    [JsonPropertyName("swaps")] public long Swaps { get; set; }
    [JsonPropertyName("iterations")] public long Iterations { get; set; }
    [JsonPropertyName("methodCalls")] public long MethodCalls { get; set; }
    [JsonPropertyName("maxDepth")] public int MaxDepth { get; set; }
    [JsonPropertyName("events")] public int Events { get; set; }
    [JsonPropertyName("truncated")] public bool Truncated { get; set; }
}
