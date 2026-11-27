namespace AlgoLab.Compiler;

/// <summary>Уровень инструментирования пользовательского кода.</summary>
public enum InstrumentationLevel
{
    /// <summary>Полное: все события (для визуализации).</summary>
    Full,
    /// <summary>Только счётчики операций, без событий (для тестов и анализа эффективности).</summary>
    CountersOnly,
    /// <summary>Без инструментирования (для замеров времени на больших данных).</summary>
    None,
}

/// <summary>Параметры компиляции пользовательского решения.</summary>
public sealed class CompilerOptions
{
    public InstrumentationLevel Instrumentation { get; set; } = InstrumentationLevel.Full;
    /// <summary>Записывать ли события исполняемых строк (Line/Iteration/Branch).</summary>
    public bool RecordLines { get; set; } = true;
    /// <summary>Проверять ли запрещённые конструкции самостоятельности.</summary>
    public bool EnforceIndependence { get; set; } = true;
}
