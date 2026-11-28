namespace AlgoLab.Execution;

/// <summary>Настраиваемые лимиты изолированного исполнения (разделы 6, 14 ТЗ).</summary>
public sealed class ExecutionLimits
{
    /// <summary>Максимальное время исполнения одного запуска, мс.</summary>
    public int TimeoutMs { get; set; } = 5_000;

    /// <summary>Предел рабочего множества процесса, байт (0 — без проверки).</summary>
    public long MemoryLimitBytes { get; set; } = 256L * 1024 * 1024;

    /// <summary>Количество параллельных запусков.</summary>
    public int MaxParallelism { get; set; } = 4;

    /// <summary>Максимальная глубина рекурсии.</summary>
    public int MaxDepth { get; set; } = 512;

    /// <summary>Максимальное количество событий трассировки.</summary>
    public int MaxEvents { get; set; } = 200_000;

    /// <summary>Интервал контрольных снимков массива.</summary>
    public int SnapshotInterval { get; set; } = 64;

    /// <summary>Максимальный размер вывода результата исполнения (result.json), байт.</summary>
    public long MaxOutputBytes { get; set; } = 1_048_576; // ~1 МБ

    /// <summary>Корневой каталог для временных файлов запусков (null — системный TEMP).</summary>
    public string? TempRoot { get; set; }
}
