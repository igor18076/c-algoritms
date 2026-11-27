using System.Text.Json.Serialization;

namespace AlgoLab.Core.Tasks;

/// <summary>Уровень сложности задачи.</summary>
public enum ProblemLevel
{
    Beginner,
    Basic,
    Intermediate,
    Advanced,
}

/// <summary>Категория задачи.</summary>
public enum ProblemCategory
{
    Search,
    Sorting,
    Array,
}

public static class ProblemLevelExtensions
{
    public static string ToDisplay(this ProblemLevel level) => level switch
    {
        ProblemLevel.Beginner => "Начальный",
        ProblemLevel.Basic => "Базовый",
        ProblemLevel.Intermediate => "Средний",
        ProblemLevel.Advanced => "Повышенный",
        _ => level.ToString(),
    };
}

public static class ProblemCategoryExtensions
{
    public static string ToDisplay(this ProblemCategory category) => category switch
    {
        ProblemCategory.Search => "Поиск",
        ProblemCategory.Sorting => "Сортировка",
        ProblemCategory.Array => "Массивы",
        _ => category.ToString(),
    };
}
