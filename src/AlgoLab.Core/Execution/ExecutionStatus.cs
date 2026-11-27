using System.Text.Json.Serialization;

namespace AlgoLab.Core.Execution;

/// <summary>Статус проверки решения (раздел 9 ТЗ).</summary>
public enum ExecutionStatus
{
    Accepted,
    WrongAnswer,
    CompilationError,
    RuntimeError,
    TimeLimitExceeded,
    MemoryLimitExceeded,
    ConstraintViolation,
    InternalError,
}
