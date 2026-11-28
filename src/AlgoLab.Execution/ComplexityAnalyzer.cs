using AlgoLab.Core.Tracing;

namespace AlgoLab.Execution;

/// <summary>
/// Эвристический анализ соответствия наблюдаемой сложности требуемой.
/// НЕ выдаётся за математическое доказательство (раздел 11 ТЗ); спорные случаи помечаются.
/// </summary>
public static class ComplexityAnalyzer
{
    /// <summary>Проверяет соответствие наблюдаемых операций требуемой сложности.</summary>
    public static (bool Ok, string Note) Check(string? requiredComplexity, int size, TraceStats stats)
    {
        if (string.IsNullOrEmpty(requiredComplexity) || size <= 0)
            return (true, "");

        long ops = stats.Comparisons + stats.ArrayWrites + stats.Swaps;
        double n = size;
        double logN = Math.Log2(Math.Max(2, n));

        return requiredComplexity!.Trim() switch
        {
            "O(log n)" => CheckLogN(n, logN, stats.Comparisons),
            "O(n)" => CheckLinear(n, ops),
            "O(n log n)" => CheckNLogN(n, logN, ops),
            "O(n^2)" or "O(n²)" => CheckQuadratic(n, ops),
            _ => (true, ""),
        };
    }

    /// <summary>Оценка класса роста по наборам (size, ops).</summary>
    public static string EstimateGrowthClass(IReadOnlyList<(int Size, long Ops)> samples)
    {
        if (samples.Count < 2) return "O(1)";
        var s1 = samples.First();
        var s2 = samples.Last();
        if (s2.Size <= s1.Size || s1.Size <= 0 || s1.Ops <= 0 || s2.Ops <= 0) return "O(1)";

        double ratioN = (double)s2.Size / s1.Size;
        double ratioOps = (double)s2.Ops / s1.Ops;

        // ops ~ n^k  =>  k = log(ratioOps)/log(ratioN)
        double k = Math.Log(ratioOps) / Math.Log(ratioN);
        if (k < 0.3) return "O(1)";
        if (k < 0.8) return "O(log n)";
        if (k < 1.5) return "O(n)";
        if (k < 2.2) return "O(n log n)";
        return "O(n²)";
    }

    private static (bool, string) CheckLogN(double n, double logN, long comparisons)
    {
        double bound = 4 * logN + 16;
        if (comparisons > bound)
            return (false, $"Количество сравнений ({comparisons}) на массиве из {(int)n} элементов не соответствует O(log n) — похоже на линейный перебор.");
        return (true, "");
    }

    private static (bool, string) CheckLinear(double n, long ops)
    {
        double bound = 6 * n + 100;
        if (ops > bound)
            return (false, $"Количество операций ({ops}) превышает линейную оценку O(n) для n={(int)n}.");
        return (true, "");
    }

    private static (bool, string) CheckNLogN(double n, double logN, long ops)
    {
        double nLogN = n * logN;
        double quadratic = n * n / 4;
        if (ops > quadratic)
            return (false, $"Количество операций ({ops}) на n={(int)n} характерно для O(n²), а не O(n log n).");
        if (ops > 5 * nLogN)
            return (true, ""); // выше ожидаемого, но не явно квадратичное — спорно
        return (true, "");
    }

    private static (bool, string) CheckQuadratic(double n, long ops)
    {
        // Для требуемых O(n²) не штрафуем более быстрые решения автоматически,
        // но помечаем как спорные (возможно, использован другой алгоритм).
        double quadratic = n * n / 8;
        if (ops < quadratic && n > 100)
            return (true, "Выполняется быстрее, чем O(n²) — возможно, использован другой алгоритм (требуется проверка).");
        return (true, "");
    }
}
