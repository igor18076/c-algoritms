using System.Text.Json.Serialization;

namespace AlgoLab.Core.Tasks;

/// <summary>Параметр метода, реализуемого студентом.</summary>
public sealed class MethodParameter
{
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("type")] public string Type { get; set; } = "int";
}
