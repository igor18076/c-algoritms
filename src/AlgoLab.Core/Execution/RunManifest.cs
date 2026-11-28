using System.Text.Json.Serialization;

namespace AlgoLab.Core.Execution;

/// <summary>
/// Манифест запуска, передаваемый изолированному процессу Runner.
/// Runner не имеет доступа к БД, сети и секретам; он получает только путь к DLL,
/// сигнатуру метода, аргументы и лимиты.
/// </summary>
public sealed class RunManifest
{
    [JsonPropertyName("solutionPath")] public string SolutionPath { get; set; } = "";
    [JsonPropertyName("typeName")] public string TypeName { get; set; } = "AlgoLab.UserCode.UserSolution";
    [JsonPropertyName("methodName")] public string MethodName { get; set; } = "";
    /// <summary>Типы параметров в порядке объявления: "int", "int[]", "bool", "string".</summary>
    [JsonPropertyName("parameterTypes")] public List<string> ParameterTypes { get; set; } = new();
    /// <summary>JSON-массив аргументов, напр. [[3,1,2], 2].</summary>
    [JsonPropertyName("argsJson")] public string ArgsJson { get; set; } = "[]";
    /// <summary>Нужно ли записывать полный журнал событий трассировки.</summary>
    [JsonPropertyName("traceEnabled")] public bool TraceEnabled { get; set; }
    /// <summary>Записывать ли события исполняемых строк.</summary>
    [JsonPropertyName("recordLines")] public bool RecordLines { get; set; } = true;
    /// <summary>Интервал контрольных снимков массива.</summary>
    [JsonPropertyName("snapshotInterval")] public int SnapshotInterval { get; set; } = 64;
    [JsonPropertyName("maxDepth")] public int MaxDepth { get; set; } = 512;
    [JsonPropertyName("maxEvents")] public int MaxEvents { get; set; } = 200_000;
    /// <summary>Предел рабочего множества процесса в байтах (0 — без проверки).</summary>
    [JsonPropertyName("memoryLimitBytes")] public long MemoryLimitBytes { get; set; }
    /// <summary>Максимальный размер вывода результата (0 — значение по умолчанию из лимитов).</summary>
    [JsonPropertyName("maxOutputBytes")] public long MaxOutputBytes { get; set; }
    /// <summary>Путь к файлу, куда Runner запишет JSON-результат.</summary>
    [JsonPropertyName("outputPath")] public string? OutputPath { get; set; }
}
