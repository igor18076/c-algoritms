using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;

namespace AlgoLab.Data;

public enum UserRole { Student, Teacher }

public class Group
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string JoinCode { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<User> Users { get; set; } = new();
}

public class User
{
    public int Id { get; set; }
    public string FullName { get; set; } = "";
    public UserRole Role { get; set; }
    public string? Username { get; set; }
    public string? PasswordHash { get; set; }
    public int? GroupId { get; set; }
    public Group? Group { get; set; }
    public List<Submission> Submissions { get; set; } = new();
    public List<SavedSolution> SavedSolutions { get; set; } = new();
}

public class Problem
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public int Order { get; set; }
    public string Title { get; set; } = "";
    public ProblemLevel Level { get; set; }
    public ProblemCategory Category { get; set; }
    public string Description { get; set; } = "";
    public string FormalStatement { get; set; } = "";
    public string InputFormat { get; set; } = "";
    public string OutputFormat { get; set; } = "";
    public string Constraints { get; set; } = "";
    public string Examples { get; set; } = "";
    public string MethodSignature { get; set; } = "";
    public string MethodName { get; set; } = "";
    public string ReturnType { get; set; } = "void";
    public string ParametersJson { get; set; } = "[]";
    public string StarterCode { get; set; } = "";
    public string? Complexity { get; set; }
    public string HintsJson { get; set; } = "[]";
    public string Visualization { get; set; } = "{}";
    public string ReferenceSolution { get; set; } = "";

    /// <summary>Задание в архиве: скрыто от студентов, остаётся доступным в редакторе преподавателя.</summary>
    public bool Archived { get; set; }

    public List<TestCase> Tests { get; set; } = new();
}

public class TestCase
{
    public int Id { get; set; }
    public int ProblemId { get; set; }
    public Problem? Problem { get; set; }
    public string Name { get; set; } = "";
    public bool IsPublic { get; set; }
    public string Category { get; set; } = "Normal";
    public string InputJson { get; set; } = "[]";
    public string ExpectedJson { get; set; } = "null";
    public bool IsLarge { get; set; }
}

public class Session
{
    public int Id { get; set; }
    public int GroupId { get; set; }
    public Group? Group { get; set; }
    public string Title { get; set; } = "";
    public DateTime StartTime { get; set; }
    public DateTime EndTime { get; set; }
    public bool ShowRating { get; set; } = true;
    public List<SessionProblem> Problems { get; set; } = new();
}

public class SessionProblem
{
    public int Id { get; set; }
    public int SessionId { get; set; }
    public Session? Session { get; set; }
    public int ProblemId { get; set; }
    public Problem? Problem { get; set; }
    public int Order { get; set; }

    /// <summary>Обязательная задача занятия (иначе — дополнительная).</summary>
    public bool IsMandatory { get; set; }
}

public class Submission
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public int ProblemId { get; set; }
    public Problem? Problem { get; set; }
    public int? SessionId { get; set; }
    public string Code { get; set; } = "";
    public ExecutionStatus Status { get; set; }
    public string StatusMessage { get; set; } = "";
    public string ReportJson { get; set; } = "{}";
    public string? TraceJson { get; set; }
    public string? ScoreJson { get; set; }
    public int PassedCount { get; set; }
    public int TotalCount { get; set; }
    public bool NeedsReview { get; set; }

    /// <summary>Назначена устная защита решения (режим «защита решения»).</summary>
    public bool NeedsOralDefense { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class SavedSolution
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public int ProblemId { get; set; }
    public Problem? Problem { get; set; }
    public string Code { get; set; } = "";
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Ответ студента в режиме «Предскажи следующий шаг».
/// Хранится только результат проверки: сам вопрос строится по фактической
/// трассе, поэтому текст вопроса и введённый ответ не нужны для аналитики.
/// </summary>
public class PredictAttempt
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User? User { get; set; }
    public int ProblemId { get; set; }
    public Problem? Problem { get; set; }

    /// <summary>Тип вопроса: compare, variable, line, return.</summary>
    public string QuestionType { get; set; } = "";

    public bool IsCorrect { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
