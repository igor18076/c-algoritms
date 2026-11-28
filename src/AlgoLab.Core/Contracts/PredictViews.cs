using System.Text.Json.Serialization;

namespace AlgoLab.Core.Contracts;

/// <summary>
/// Результат проверки ответа в режиме «Предскажи следующий шаг».
/// Возвращается вместе с накопленным счётом студента по задаче.
/// </summary>
public sealed class PredictResponse
{
    [JsonPropertyName("score")] public PredictScoreView Score { get; set; } = new();
}

/// <summary>Счёт студента по конкретной задаче: верных ответов из общего числа.</summary>
public sealed class PredictScoreView
{
    [JsonPropertyName("correct")] public int Correct { get; set; }
    [JsonPropertyName("total")] public int Total { get; set; }
}

/// <summary>
/// Агрегированная статистика предсказаний для преподавателя.
/// <see cref="Rows"/> — разбивка «студент × задача»; <see cref="ByStudent"/> и
/// <see cref="ByProblem"/> — сводные срезы; <see cref="Totals"/> — общие метрики.
/// </summary>
public sealed class TeacherPredictView
{
    [JsonPropertyName("rows")] public List<PredictStatRowView> Rows { get; set; } = new();
    [JsonPropertyName("byStudent")] public List<PredictStudentRowView> ByStudent { get; set; } = new();
    [JsonPropertyName("byProblem")] public List<PredictProblemRowView> ByProblem { get; set; } = new();
    [JsonPropertyName("totals")] public PredictTotalsView Totals { get; set; } = new();
}

/// <summary>Строка статистики по паре «студент — задача».</summary>
public sealed class PredictStatRowView
{
    [JsonPropertyName("studentId")] public int StudentId { get; set; }
    [JsonPropertyName("studentName")] public string StudentName { get; set; } = "";
    [JsonPropertyName("problemSlug")] public string ProblemSlug { get; set; } = "";
    [JsonPropertyName("problemTitle")] public string ProblemTitle { get; set; } = "";
    [JsonPropertyName("total")] public int Total { get; set; }
    [JsonPropertyName("correct")] public int Correct { get; set; }

    /// <summary>Доля верных ответов 0..1 (0, если попыток нет).</summary>
    [JsonPropertyName("accuracy")] public double Accuracy { get; set; }
}

/// <summary>Сводная статистика по студенту (по всем задачам).</summary>
public sealed class PredictStudentRowView
{
    [JsonPropertyName("studentId")] public int StudentId { get; set; }
    [JsonPropertyName("studentName")] public string StudentName { get; set; } = "";
    [JsonPropertyName("total")] public int Total { get; set; }
    [JsonPropertyName("correct")] public int Correct { get; set; }
    [JsonPropertyName("accuracy")] public double Accuracy { get; set; }
}

/// <summary>Сводная статистика по задаче (по всем студентам).</summary>
public sealed class PredictProblemRowView
{
    [JsonPropertyName("problemSlug")] public string ProblemSlug { get; set; } = "";
    [JsonPropertyName("problemTitle")] public string ProblemTitle { get; set; } = "";
    [JsonPropertyName("total")] public int Total { get; set; }
    [JsonPropertyName("correct")] public int Correct { get; set; }
    [JsonPropertyName("accuracy")] public double Accuracy { get; set; }
}

/// <summary>Общие метрики по всем ответам режима предсказаний.</summary>
public sealed class PredictTotalsView
{
    [JsonPropertyName("total")] public int Total { get; set; }
    [JsonPropertyName("correct")] public int Correct { get; set; }
    [JsonPropertyName("accuracy")] public double Accuracy { get; set; }
    [JsonPropertyName("studentCount")] public int StudentCount { get; set; }
    [JsonPropertyName("problemCount")] public int ProblemCount { get; set; }
}
