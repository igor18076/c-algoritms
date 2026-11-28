using System.Text.Json;
using AlgoLab.Core.Contracts;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;
using AlgoLab.Data;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Web.Services;

/// <summary>Маппинг сущностей БД в контракты и вычисление статусов прогресса.</summary>
public sealed class ProblemService
{
    private readonly AppDbContext _db;

    public ProblemService(AppDbContext db) => _db = db;

    public static TaskSeed ToTaskSeed(Problem p) => new()
    {
        Slug = p.Slug,
        Title = p.Title,
        Level = p.Level,
        Category = p.Category,
        MethodName = p.MethodName,
        ReturnType = p.ReturnType,
        MethodSignature = p.MethodSignature,
        Parameters = JsonSerializer.Deserialize<List<MethodParameter>>(p.ParametersJson) ?? new(),
        StarterCode = p.StarterCode,
        Complexity = p.Complexity,
        ReferenceSolution = p.ReferenceSolution,
        Tests = p.Tests.Select(t => new TestCaseSeed
        {
            Name = t.Name,
            IsPublic = t.IsPublic,
            Category = t.Category,
            InputJson = t.InputJson,
            ExpectedJson = t.ExpectedJson,
            IsLarge = t.IsLarge,
        }).ToList(),
    };

    public async Task<ProblemView> ToViewAsync(Problem p, int? userId)
    {
        var view = new ProblemView
        {
            Slug = p.Slug,
            Order = p.Order,
            Title = p.Title,
            Level = p.Level,
            LevelDisplay = p.Level.ToDisplay(),
            Category = p.Category,
            CategoryDisplay = p.Category.ToDisplay(),
            Description = p.Description,
            FormalStatement = p.FormalStatement,
            InputFormat = p.InputFormat,
            OutputFormat = p.OutputFormat,
            Constraints = p.Constraints,
            Examples = p.Examples,
            MethodSignature = p.MethodSignature,
            MethodName = p.MethodName,
            ReturnType = p.ReturnType,
            Parameters = JsonSerializer.Deserialize<List<MethodParameter>>(p.ParametersJson) ?? new(),
            StarterCode = p.StarterCode,
            Complexity = p.Complexity,
            Hints = JsonSerializer.Deserialize<List<string>>(p.HintsJson) ?? new(),
            Visualization = p.Visualization,
            PublicTests = p.Tests.Where(t => t.IsPublic)
                .Select(t => new PublicTestCase { Name = t.Name, Input = t.InputJson, Expected = t.ExpectedJson })
                .ToList(),
        };

        if (userId is not null)
        {
            var saved = await _db.SavedSolutions
                .FirstOrDefaultAsync(s => s.UserId == userId && s.ProblemId == p.Id);
            view.LastCode = saved?.Code;
            view.Status = await GetStatusAsync(userId.Value, p.Id);
        }
        return view;
    }

    public async Task<CellStatus> GetStatusAsync(int userId, int problemId)
    {
        var accepted = await _db.Submissions.AnyAsync(s =>
            s.UserId == userId && s.ProblemId == problemId && s.Status == ExecutionStatus.Accepted);
        if (accepted) return CellStatus.Solved;
        var hasSubmission = await _db.Submissions.AnyAsync(s => s.UserId == userId && s.ProblemId == problemId);
        if (hasSubmission) return CellStatus.HasErrors;
        var hasSaved = await _db.SavedSolutions.AnyAsync(s => s.UserId == userId && s.ProblemId == problemId);
        return hasSaved ? CellStatus.InProgress : CellStatus.NotStarted;
    }
}
