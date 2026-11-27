using System.Text;

namespace AlgoLab.Core.Tracing;

/// <summary>
/// Рантайм-трассировщик. Инструментированный пользовательский код вызывает статические
/// методы этого класса; класс ведёт журнал событий, счётчики операций и поддерживает
/// контрольные снимки состояния массивов для перемотки.
///
/// ВАЖНО: экземпляр этого типа исполняется ТОЛЬКО внутри изолированного процесса Runner,
/// никогда в процессе веб-приложения. Состояние статично и рассчитано на один запуск
/// решения за процесс.
/// </summary>
public static class Tracer
{
    private static readonly List<TraceEvent> Events = new();
    private static readonly Dictionary<string, int[]> Arrays = new();
    private static readonly Stack<string> CallStack = new();
    private static int _seq;
    private static long _comparisons;
    private static long _reads;
    private static long _writes;
    private static long _swaps;
    private static long _iterations;
    private static long _calls;
    private static int _maxDepthSeen;
    private static int _sinceSnapshot;
    private static bool _truncated;
    private static bool _enabled = true;

    /// <summary>Включает/выключает запись событий (счётчики работают всегда).</summary>
    public static bool Enabled { get => _enabled; set => _enabled = value; }

    /// <summary>Максимальное количество записываемых событий трассировки.</summary>
    public static int MaxEvents { get; set; } = 200_000;

    /// <summary>Максимально допустимая глубина рекурсии.</summary>
    public static int MaxDepth { get; set; } = 512;

    /// <summary>Интервал контрольных снимков массива (в событиях).</summary>
    public static int SnapshotInterval { get; set; } = 64;

    /// <summary>Флаг кооперативной отмены, выставляется сторожевым потоком.</summary>
    public static bool AbortRequested { get; set; }

    /// <summary>Превышен ли лимит записанных событий.</summary>
    public static bool Truncated => _truncated;

    /// <summary>Сбрасывает всё состояние для нового запуска.</summary>
    public static void Reset()
    {
        Events.Clear();
        Arrays.Clear();
        CallStack.Clear();
        _seq = 0;
        _comparisons = _reads = _writes = _swaps = _iterations = _calls = 0;
        _maxDepthSeen = 0;
        _sinceSnapshot = 0;
        _truncated = false;
        AbortRequested = false;
        _enabled = true;
    }

    public static TraceStats GetStats() => new()
    {
        Comparisons = _comparisons,
        ArrayReads = _reads,
        ArrayWrites = _writes,
        Swaps = _swaps,
        Iterations = _iterations,
        MethodCalls = _calls,
        MaxDepth = _maxDepthSeen,
        Events = Events.Count,
        Truncated = _truncated,
    };

    /// <summary>Возвращает копию журнала событий (после завершения исполнения).</summary>
    public static IReadOnlyList<TraceEvent> Drain() => Events.ToArray();

    // ---------- Инструментированные вызовы ----------

    public static void Line(int line)
    {
        CheckAbort();
        if (!_enabled) return;
        if (!CanRecord()) return;
        Emit(new TraceEvent { Type = TraceEventType.Line, Line = line });
    }

    public static void EnterMethod(string name, int line)
    {
        CheckAbort();
        _calls++;
        CallStack.Push(name);
        if (CallStack.Count > MaxDepth)
        {
            throw new ExecutionAbortedException("Превышена максимальная глубина рекурсии (" + MaxDepth + ").");
        }
        _maxDepthSeen = Math.Max(_maxDepthSeen, CallStack.Count);
        if (!_enabled) return;
        if (!CanRecord()) return;
        Emit(new TraceEvent { Type = TraceEventType.MethodEnter, Line = line, Method = name, Depth = CallStack.Count });
    }

    public static void ExitMethod(string name, object? ret, int line)
    {
        if (_enabled && CanRecord())
        {
            var e = new TraceEvent { Type = TraceEventType.MethodExit, Line = line, Method = name, Depth = CallStack.Count };
            SetValue(e, ret);
            Emit(e);
        }
        if (CallStack.Count > 0) CallStack.Pop();
    }

    public static void Return(object? ret, int line)
    {
        CheckAbort();
        if (!_enabled) return;
        if (!CanRecord()) return;
        var e = new TraceEvent { Type = TraceEventType.Return, Line = line, Method = CurrentMethod, Depth = CallStack.Count };
        SetValue(e, ret);
        Emit(e);
    }

    public static int ReadElement(string name, int[] a, int i, int line)
    {
        CheckAbort();
        if (_enabled) RegisterArray(name, a);
        _reads++;
        if (!_enabled) return a[i];
        if (!CanRecord()) return a[i];
        var e = new TraceEvent { Type = TraceEventType.ArrayRead, Line = line, Array = name, Index = i, Value = a[i], Method = CurrentMethod, Depth = CallStack.Count };
        Emit(e);
        return e.Value!.Value;
    }

    public static int WriteElement(string name, int[] a, int i, int v, int line)
    {
        CheckAbort();
        if (_enabled) RegisterArray(name, a);
        _writes++;
        int old = a[i];
        a[i] = v;
        if (Arrays.TryGetValue(name, out var copy)) copy[i] = v;
        if (_enabled && CanRecord())
        {
            Emit(new TraceEvent { Type = TraceEventType.ArrayWrite, Line = line, Array = name, Index = i, OldValue = old, NewValue = v, Method = CurrentMethod, Depth = CallStack.Count });
        }
        MaybeSnapshot(name, a);
        return v;
    }

    public static void SwapElements(string name, int[] a, int i, int j, int line)
    {
        CheckAbort();
        if (_enabled) RegisterArray(name, a);
        _swaps++;
        int va = a[i], vb = a[j];
        a[i] = vb;
        a[j] = va;
        if (Arrays.TryGetValue(name, out var copy))
        {
            copy[i] = vb;
            copy[j] = va;
        }
        if (_enabled && CanRecord())
        {
            Emit(new TraceEvent { Type = TraceEventType.Swap, Line = line, Array = name, IndexA = i, IndexB = j, ValueA = va, ValueB = vb, Method = CurrentMethod, Depth = CallStack.Count });
        }
        MaybeSnapshot(name, a);
    }

    public static bool CmpInt(int a, int b, string op, int line)
    {
        CheckAbort();
        _comparisons++;
        bool result = op switch
        {
            "<" => a < b,
            ">" => a > b,
            "<=" => a <= b,
            ">=" => a >= b,
            "==" => a == b,
            "!=" => a != b,
            _ => throw new ExecutionAbortedException("Неподдерживаемый оператор сравнения: " + op),
        };
        if (_enabled && CanRecord())
        {
            Emit(new TraceEvent { Type = TraceEventType.Compare, Line = line, Left = a, Right = b, Op = op, Result = result, Method = CurrentMethod, Depth = CallStack.Count });
        }
        return result;
    }

    public static void VariableSet(string name, string type, object? value, int line)
    {
        CheckAbort();
        if (!_enabled) return;
        if (!CanRecord()) return;
        var e = new TraceEvent { Type = TraceEventType.VariableSet, Line = line, Name = name, VarType = type, Method = CurrentMethod, Depth = CallStack.Count };
        SetValue(e, value);
        Emit(e);
        if (value is int[] arr && name is not null) RegisterArray(name, arr);
    }

    public static bool Branch(string condition, bool taken, int line)
    {
        CheckAbort();
        if (_enabled && CanRecord())
        {
            Emit(new TraceEvent { Type = TraceEventType.Branch, Line = line, StringValue = condition, Result = taken, Method = CurrentMethod, Depth = CallStack.Count });
        }
        return taken;
    }

    public static void Iteration(int loopLine, int line)
    {
        CheckAbort();
        _iterations++;
        if (!_enabled) return;
        if (!CanRecord()) return;
        Emit(new TraceEvent { Type = TraceEventType.LoopIteration, Line = line, LoopLine = loopLine, Iteration = (int)_iterations, Method = CurrentMethod, Depth = CallStack.Count });
    }

    /// <summary>Контрольный снимок состояния массива.</summary>
    public static void Snapshot(string name, int[] a, int line = 0)
    {
        RegisterArray(name, a, force: true);
        if (!_enabled) return;
        if (!CanRecord()) return;
        Emit(new TraceEvent { Type = TraceEventType.Snapshot, Line = line, Array = name, Snapshot = (int[])a.Clone(), Method = CurrentMethod, Depth = CallStack.Count });
        _sinceSnapshot = 0;
    }

    public static void RecordException(Exception ex, int line = 0)
    {
        if (_enabled && CanRecord())
        {
            Emit(new TraceEvent { Type = TraceEventType.ExceptionThrown, Line = line, Message = ex.Message, ExceptionType = ex.GetType().Name, Method = CurrentMethod, Depth = CallStack.Count });
        }
    }

    // ---------- Вспомогательные ----------

    private static string? CurrentMethod => CallStack.Count > 0 ? CallStack.Peek() : null;

    private static bool CanRecord()
    {
        if (Events.Count >= MaxEvents)
        {
            _truncated = true;
            return false;
        }
        return true;
    }

    private static void Emit(TraceEvent e)
    {
        e.Seq = _seq++;
        e.Depth = e.Depth == 0 ? CallStack.Count : e.Depth;
        Events.Add(e);
    }

    private static void RegisterArray(string name, int[] a, bool force = false)
    {
        if (!Arrays.ContainsKey(name) || force)
        {
            Arrays[name] = (int[])a.Clone();
            _sinceSnapshot = 0;
        }
    }

    private static void MaybeSnapshot(string name, int[] a)
    {
        _sinceSnapshot++;
        if (_sinceSnapshot >= SnapshotInterval && _enabled && CanRecord())
        {
            Emit(new TraceEvent { Type = TraceEventType.Snapshot, Line = 0, Array = name, Snapshot = (int[])a.Clone(), Method = CurrentMethod, Depth = CallStack.Count });
            _sinceSnapshot = 0;
        }
    }

    private static void SetValue(TraceEvent e, object? v)
    {
        switch (v)
        {
            case null:
                e.StringValue = "null";
                break;
            case int i:
                e.Value = i;
                break;
            case long l:
                e.Value = (int)l;
                break;
            case bool b:
                e.StringValue = b ? "true" : "false";
                break;
            case string s:
                e.StringValue = s;
                break;
            case int[] arr:
                e.Snapshot = (int[])arr.Clone();
                e.VarType = "int[]";
                break;
            default:
                e.StringValue = v.ToString();
                break;
        }
    }

    private static void CheckAbort()
    {
        if (AbortRequested)
        {
            throw new ExecutionAbortedException("Исполнение прервано: превышен лимит ресурсов (время/память).");
        }
    }

    /// <summary>Диагностика (только для отладки, не вызывается из пользовательского кода).</summary>
    public static string Describe()
    {
        var sb = new StringBuilder();
        sb.Append("comparisons=").Append(_comparisons)
          .Append(" reads=").Append(_reads)
          .Append(" writes=").Append(_writes)
          .Append(" swaps=").Append(_swaps)
          .Append(" iterations=").Append(_iterations)
          .Append(" calls=").Append(_calls)
          .Append(" events=").Append(Events.Count);
        return sb.ToString();
    }
}
