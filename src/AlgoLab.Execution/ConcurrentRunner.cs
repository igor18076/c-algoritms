using AlgoLab.Core.Execution;

namespace AlgoLab.Execution;

/// <summary>
/// Управляемая очередь исполнения пользовательского кода с ограничением параллелизма.
/// </summary>
public sealed class ConcurrentRunner
{
    private readonly CodeRunner _runner;
    private readonly SemaphoreSlim _semaphore;
    private long _queued;

    public ConcurrentRunner(ExecutionLimits limits, string runnerDll, string? dotnetPath = null)
    {
        _runner = new CodeRunner(limits, runnerDll, dotnetPath);
        _semaphore = new SemaphoreSlim(Math.Max(1, limits.MaxParallelism));
    }

    public int Pending => (int)Interlocked.Read(ref _queued);

    public async Task<ExecutionResult> RunAsync(RunManifest manifest, CancellationToken ct = default)
    {
        Interlocked.Increment(ref _queued);
        try
        {
            await _semaphore.WaitAsync(ct).ConfigureAwait(false);
        }
        catch
        {
            Interlocked.Decrement(ref _queued);
            throw;
        }
        try
        {
            return await Task.Run(() => _runner.Run(manifest), ct).ConfigureAwait(false);
        }
        finally
        {
            _semaphore.Release();
            Interlocked.Decrement(ref _queued);
        }
    }
}
