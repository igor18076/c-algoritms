using System.Text.Json.Serialization;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;

namespace AlgoLab.Core.Contracts;

/// <summary>
/// Задание в редакторе преподавателя: полные данные, включая эталонное решение
/// и все тесты (в том числе скрытые). Отдаётся только роли Teacher.
/// </summary>
public sealed class ProblemEditorView
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("slug")] public string Slug { get; set; } = "";
    [JsonPropertyName("order")] public int Order { get; set; }
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("level")] public ProblemLevel Level { get; set; }
    [JsonPropertyName("levelDisplay")] public string LevelDisplay { get; set; } = "";
    [JsonPropertyName("category")] public ProblemCategory Category { get; set; }
    [JsonPropertyName("categoryDisplay")] public string CategoryDisplay { get; set; } = "";
    [JsonPropertyName("description")] public string Description { get; set; } = "";
    [JsonPropertyName("formalStatement")] public string FormalStatement { get; set; } = "";
    [JsonPropertyName("inputFormat")] public string InputFormat { get; set; } = "";
    [JsonPropertyName("outputFormat")] public string OutputFormat { get; set; } = "";
    [JsonPropertyName("constraints")] public string Constraints { get; set; } = "";
    [JsonPropertyName("examples")] public string Examples { get; set; } = "";
    [JsonPropertyName("methodSignature")] public string MethodSignature { get; set; } = "";
    [JsonPropertyName("methodName")] public string MethodName { get; set; } = "";
    [JsonPropertyName("returnType")] public string ReturnType { get; set; } = "void";
    [JsonPropertyName("parameters")] public List<MethodParameter> Parameters { get; set; } = new();
    [JsonPropertyName("starterCode")] public string StarterCode { get; set; } = "";
    [JsonPropertyName("complexity")] public string? Complexity { get; set; }
    [JsonPropertyName("hints")] public List<string> Hints { get; set; } = new();
    [JsonPropertyName("visualization")] public string Visualization { get; set; } = "{}";
    [JsonPropertyName("referenceSolution")] public string ReferenceSolution { get; set; } = "";
    [JsonPropertyName("archived")] public bool Archived { get; set; }
    [JsonPropertyName("tests")] public List<TestCaseEditorView> Tests { get; set; } = new();
}

/// <summary>Тест задания в редакторе (видны ожидаемые результаты скрытых тестов).</summary>
public sealed class TestCaseEditorView
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("isPublic")] public bool IsPublic { get; set; }
    [JsonPropertyName("category")] public string Category { get; set; } = "Normal";
    [JsonPropertyName("inputJson")] public string InputJson { get; set; } = "[]";
    [JsonPropertyName("expectedJson")] public string ExpectedJson { get; set; } = "null";
    [JsonPropertyName("isLarge")] public bool IsLarge { get; set; }
}

/// <summary>Учебная группа в панели преподавателя.</summary>
public sealed class GroupView
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("joinCode")] public string JoinCode { get; set; } = "";
    [JsonPropertyName("createdAt")] public DateTime CreatedAt { get; set; }
    [JsonPropertyName("studentCount")] public int StudentCount { get; set; }
}

/// <summary>Практическое занятие (детали).</summary>
public sealed class SessionView
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("groupId")] public int GroupId { get; set; }
    [JsonPropertyName("groupName")] public string GroupName { get; set; } = "";
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("startTime")] public DateTime StartTime { get; set; }
    [JsonPropertyName("endTime")] public DateTime EndTime { get; set; }
    [JsonPropertyName("isActive")] public bool IsActive { get; set; }
    [JsonPropertyName("showRating")] public bool ShowRating { get; set; }
    [JsonPropertyName("problems")] public List<SessionProblemView> Problems { get; set; } = new();
}

/// <summary>Связь «занятие — задача».</summary>
public sealed class SessionProblemView
{
    [JsonPropertyName("problemId")] public int ProblemId { get; set; }
    [JsonPropertyName("slug")] public string Slug { get; set; } = "";
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("order")] public int Order { get; set; }
    [JsonPropertyName("isMandatory")] public bool IsMandatory { get; set; }
    [JsonPropertyName("archived")] public bool Archived { get; set; }
}

/// <summary>Краткая карточка занятия в списке.</summary>
public sealed class SessionSummaryView
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("groupId")] public int GroupId { get; set; }
    [JsonPropertyName("groupName")] public string GroupName { get; set; } = "";
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("startTime")] public DateTime StartTime { get; set; }
    [JsonPropertyName("endTime")] public DateTime EndTime { get; set; }
    [JsonPropertyName("isActive")] public bool IsActive { get; set; }
    [JsonPropertyName("showRating")] public bool ShowRating { get; set; }
    [JsonPropertyName("problemCount")] public int ProblemCount { get; set; }
    [JsonPropertyName("mandatoryCount")] public int MandatoryCount { get; set; }
    [JsonPropertyName("optionalCount")] public int OptionalCount { get; set; }
}

/// <summary>Текущая активность студентов (последние попытки и сохранения).</summary>
public sealed class TeacherActivityView
{
    [JsonPropertyName("submissions")] public List<ActivitySubmissionView> Submissions { get; set; } = new();
    [JsonPropertyName("saves")] public List<ActivitySavedSolutionView> Saves { get; set; } = new();
}

public sealed class ActivitySubmissionView
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("studentId")] public int StudentId { get; set; }
    [JsonPropertyName("studentName")] public string StudentName { get; set; } = "";
    [JsonPropertyName("problemSlug")] public string ProblemSlug { get; set; } = "";
    [JsonPropertyName("problemTitle")] public string ProblemTitle { get; set; } = "";
    [JsonPropertyName("status")] public ExecutionStatus Status { get; set; }
    [JsonPropertyName("statusMessage")] public string StatusMessage { get; set; } = "";
    [JsonPropertyName("passedCount")] public int PassedCount { get; set; }
    [JsonPropertyName("totalCount")] public int TotalCount { get; set; }
    [JsonPropertyName("needsReview")] public bool NeedsReview { get; set; }
    [JsonPropertyName("needsOralDefense")] public bool NeedsOralDefense { get; set; }
    [JsonPropertyName("createdAt")] public DateTime CreatedAt { get; set; }
}

public sealed class ActivitySavedSolutionView
{
    [JsonPropertyName("studentId")] public int StudentId { get; set; }
    [JsonPropertyName("studentName")] public string StudentName { get; set; } = "";
    [JsonPropertyName("problemSlug")] public string ProblemSlug { get; set; } = "";
    [JsonPropertyName("problemTitle")] public string ProblemTitle { get; set; } = "";
    [JsonPropertyName("updatedAt")] public DateTime UpdatedAt { get; set; }
}

/// <summary>Последний сохранённый код студента по задаче.</summary>
public sealed class SavedCodeView
{
    [JsonPropertyName("studentId")] public int StudentId { get; set; }
    [JsonPropertyName("studentName")] public string StudentName { get; set; } = "";
    [JsonPropertyName("problemSlug")] public string ProblemSlug { get; set; } = "";
    [JsonPropertyName("problemTitle")] public string ProblemTitle { get; set; } = "";
    [JsonPropertyName("code")] public string? Code { get; set; }
    [JsonPropertyName("updatedAt")] public DateTime? UpdatedAt { get; set; }
}
