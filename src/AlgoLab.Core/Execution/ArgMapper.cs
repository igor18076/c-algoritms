using System.Text.Json;

namespace AlgoLab.Core.Execution;

/// <summary>
/// Преобразование аргументов между JSON и типизированными значениями.
/// Используется как Runner'ом (изолированный процесс), так и сервером для эталонных решений.
/// </summary>
public static class ArgMapper
{
    public static object?[] MapArgs(string argsJson, IReadOnlyList<string> parameterTypes)
    {
        using var doc = JsonDocument.Parse(argsJson);
        var root = doc.RootElement;
        if (root.ValueKind != JsonValueKind.Array)
            throw new InvalidDataException("Аргументы должны быть JSON-массивом.");

        var arr = root.EnumerateArray().ToList();
        if (arr.Count != parameterTypes.Count)
            throw new InvalidDataException($"Ожидается {parameterTypes.Count} аргументов, получено {arr.Count}.");

        var result = new object?[arr.Count];
        for (int i = 0; i < arr.Count; i++)
        {
            result[i] = MapValue(arr[i], parameterTypes[i]);
        }
        return result;
    }

    public static object? MapValue(JsonElement el, string type) => type switch
    {
        "int" => el.GetInt32(),
        "int[]" => el.EnumerateArray().Select(e => e.GetInt32()).ToArray(),
        "long" => el.GetInt64(),
        "bool" => el.GetBoolean(),
        "string" => el.GetString(),
        _ => throw new InvalidDataException("Неподдерживаемый тип параметра: " + type),
    };

    public static string Jsonify(object? v)
    {
        return v switch
        {
            null => "null",
            int[] arr => JsonSerializer.Serialize(arr),
            bool b => b ? "true" : "false",
            int i => JsonSerializer.Serialize(i),
            long l => JsonSerializer.Serialize(l),
            string s => JsonSerializer.Serialize(s),
            _ => JsonSerializer.Serialize(v),
        };
    }

    /// <summary>Проверяет, что две строки-типа совместимы (нормализуя пробелы).</summary>
    public static bool TypeMatches(string a, string b) =>
        Normalize(a) == Normalize(b);

    private static string Normalize(string t) => t.Replace(" ", "").ToLowerInvariant();
}
