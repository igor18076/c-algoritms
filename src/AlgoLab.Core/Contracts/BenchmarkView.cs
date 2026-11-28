using System.Text.Json.Serialization;

namespace AlgoLab.Core.Contracts;

/// <summary>Отчёт сравнения алгоритмов (раздел 11 ТЗ).</summary>
public sealed class BenchmarkReport
{
    [JsonPropertyName("series")] public List<BenchmarkSeries> Series { get; set; } = new();
    [JsonPropertyName("sizes")] public List<int> Sizes { get; set; } = new();
}

public sealed class BenchmarkSeries
{
    [JsonPropertyName("label")] public string Label { get; set; } = "";
    [JsonPropertyName("growthClass")] public string GrowthClass { get; set; } = "";
    [JsonPropertyName("points")] public List<BenchmarkPoint> Points { get; set; } = new();
}

public sealed class BenchmarkPoint
{
    [JsonPropertyName("size")] public int Size { get; set; }
    [JsonPropertyName("comparisons")] public long Comparisons { get; set; }
    [JsonPropertyName("arrayReads")] public long ArrayReads { get; set; }
    [JsonPropertyName("arrayWrites")] public long ArrayWrites { get; set; }
    [JsonPropertyName("swaps")] public long Swaps { get; set; }
    [JsonPropertyName("timeMs")] public long TimeMs { get; set; }
}
