namespace AlgoLab.Core.Tracing;

/// <summary>
/// Единая модель типов событий трассировки (раздел 7 ТЗ).
/// </summary>
public enum TraceEventType
{
    /// <summary>Исполняемая строка исходного кода (подсветка).</summary>
    Line,
    /// <summary>Чтение элемента массива.</summary>
    ArrayRead,
    /// <summary>Изменение элемента массива.</summary>
    ArrayWrite,
    /// <summary>Перестановка двух элементов массива.</summary>
    Swap,
    /// <summary>Сравнение значений.</summary>
    Compare,
    /// <summary>Изменение локальной переменной.</summary>
    VariableSet,
    /// <summary>Выполнение условной конструкции.</summary>
    Branch,
    /// <summary>Итерация цикла.</summary>
    LoopIteration,
    /// <summary>Вызов метода.</summary>
    MethodEnter,
    /// <summary>Завершение метода.</summary>
    MethodExit,
    /// <summary>Возвращаемое значение.</summary>
    Return,
    /// <summary>Возникновение исключения.</summary>
    ExceptionThrown,
    /// <summary>Контрольный снимок состояния массива (для перемотки).</summary>
    Snapshot,
}
