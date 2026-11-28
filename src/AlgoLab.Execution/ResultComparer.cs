using System.Text.Json;
using AlgoLab.Core.Tasks;

namespace AlgoLab.Execution;

/// <summary>Сравнение фактического результата с ожидаемым, включая проверку мультимножества.</summary>
public static class ResultComparer
{
    public static (bool Pass, string Message) Compare(TaskSeed task, string inputJson, string expectedJson, string? actualJson)
    {
        if (actualJson is null)
            return (false, "нет результата");

        bool isArrayResult = task.ReturnType == "void" || task.ReturnType == "int[]";

        if (isArrayResult)
        {
            var actual = ParseIntArray(actualJson);
            var expected = ParseIntArray(expectedJson);
            bool ordered = actual.SequenceEqual(expected);

            // Для сортировок на месте дополнительно проверяем сохранение исходного мультимножества.
            bool needMultiset = task.Category == ProblemCategory.Sorting && task.ReturnType == "void";
            if (needMultiset)
            {
                var input = ParseFirstIntArray(inputJson);
                bool multiset = MultisetEquals(actual, input);
                if (ordered && multiset) return (true, "ok");
                if (!multiset) return (false, "нарушено исходное множество элементов");
                return (false, "результат не отсортирован корректно");
            }

            return ordered ? (true, "ok") : (false, "массив не соответствует ожидаемому");
        }

        // int / bool / long — точное совпадение строкового представления.
        return actualJson == expectedJson
            ? (true, "ok")
            : (false, $"ожидалось {expectedJson}, получено {actualJson}");
    }

    public static int[] ParseIntArray(string json)
    {
        return JsonSerializer.Deserialize<int[]>(json) ?? Array.Empty<int>();
    }

    public static int[] ParseFirstIntArray(string inputJson)
    {
        using var doc = JsonDocument.Parse(inputJson);
        var root = doc.RootElement;
        if (root.ValueKind != JsonValueKind.Array) return Array.Empty<int>();
        foreach (var el in root.EnumerateArray())
        {
            if (el.ValueKind == JsonValueKind.Array)
                return el.EnumerateArray().Select(e => e.GetInt32()).ToArray();
        }
        return Array.Empty<int>();
    }

    public static int InputArrayLength(string inputJson)
    {
        return ParseFirstIntArray(inputJson).Length;
    }

    private static bool MultisetEquals(int[] a, int[] b)
    {
        if (a.Length != b.Length) return false;
        var ca = a.OrderBy(x => x).ToArray();
        var cb = b.OrderBy(x => x).ToArray();
        return ca.SequenceEqual(cb);
    }
}
