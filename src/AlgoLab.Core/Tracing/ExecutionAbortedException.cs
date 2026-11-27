namespace AlgoLab.Core.Tracing;

/// <summary>
/// Исключение, которое выбрасывается трассировщиком при превышении
/// одного из исполняемых лимитов (время, память, глубина рекурсии, операции трассировки).
/// </summary>
public sealed class ExecutionAbortedException : Exception
{
    public ExecutionAbortedException(string message) : base(message) { }
}
