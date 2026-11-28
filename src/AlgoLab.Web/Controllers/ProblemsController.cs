using System.Security.Claims;
using System.Text.Json;
using AlgoLab.Core.Contracts;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;
using AlgoLab.Data;
using AlgoLab.Execution;
using AlgoLab.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Web.Controllers;

[ApiController]
[Route("api")]
[Authorize]
public class ProblemsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ProblemService _problems;
    private readonly SolutionTester _tester;
    private readonly BenchmarkRunner _benchmark;

    public ProblemsController(AppDbContext db, ProblemService problems, SolutionTester tester, BenchmarkRunner benchmark)
    {
        _db = db;
        _problems = problems;
        _tester = tester;
        _benchmark = benchmark;
    }

    [HttpGet("problems")]
    public async Task<IActionResult> List()
    {
        var userId = GetUserId();
        var problems = await LoadVisibleProblemsAsync(userId);
        var result = new List<object>();
        foreach (var (p, isMandatory) in problems)
        {
            result.Add(new
            {
                p.Slug,
                p.Order,
                p.Title,
                p.Level,
                levelDisplay = p.Level.ToDisplay(),
                p.Category,
                categoryDisplay = p.Category.ToDisplay(),
                isMandatory,
                status = userId is null ? CellStatus.NotStarted : await _problems.GetStatusAsync(userId.Value, p.Id),
            });
        }
        return Ok(result);
    }

    [HttpGet("problems/{slug}")]
    public async Task<IActionResult> Detail(string slug)
    {
        var p = await _db.Problems.Include(x => x.Tests)
            .FirstOrDefaultAsync(x => x.Slug == slug && !x.Archived);
        if (p is null) return NotFound();
        return Ok(await _problems.ToViewAsync(p, GetUserId()));
    }

    [HttpGet("problems/{slug}/individual-input")]
    public async Task<IActionResult> IndividualInput(string slug)
    {
        var userId = GetUserId();
        if (userId is null) return Unauthorized();
        var p = await _db.Problems.FirstOrDefaultAsync(x => x.Slug == slug && !x.Archived);
        if (p is null) return NotFound();

        var seed = ProblemService.ToTaskSeed(p);
        var input = IndividualInputGenerator.Generate(seed, userId.Value, p.Id, null);
        return Ok(new { inputJson = input });
    }

    public sealed class RunRequest
    {
        public string Code { get; set; } = "";
        public string InputJson { get; set; } = "[]";
        public bool Trace { get; set; }
    }

    [HttpPost("problems/{slug}/run")]
    public async Task<IActionResult> Run(string slug, [FromBody] RunRequest req)
    {
        var p = await _db.Problems.Include(x => x.Tests)
            .FirstOrDefaultAsync(x => x.Slug == slug && !x.Archived);
        if (p is null) return NotFound();

        var seed = ProblemService.ToTaskSeed(p);
        var result = await _tester.RunAsync(seed, req.Code, req.InputJson, req.Trace);
        return Ok(result);
    }

    public sealed class CheckRequest
    {
        public string Code { get; set; } = "";
    }

    [HttpPost("problems/{slug}/check")]
    public async Task<IActionResult> Check(string slug, [FromBody] CheckRequest req)
    {
        var userId = GetUserId();
        if (userId is null) return Unauthorized();

        var p = await _db.Problems.Include(x => x.Tests)
            .FirstOrDefaultAsync(x => x.Slug == slug && !x.Archived);
        if (p is null) return NotFound();

        var seed = ProblemService.ToTaskSeed(p);
        var report = await _tester.CheckAsync(seed, req.Code);

        var submission = new Submission
        {
            UserId = userId.Value,
            ProblemId = p.Id,
            Code = req.Code,
            Status = report.Status,
            StatusMessage = report.StatusMessage,
            ReportJson = JsonSerializer.Serialize(report),
            ScoreJson = report.Score is null ? null : JsonSerializer.Serialize(report.Score),
            PassedCount = report.PassedCount,
            TotalCount = report.TotalCount,
            NeedsReview = report.Score?.NeedsReview ?? false,
        };
        _db.Submissions.Add(submission);
        await _db.SaveChangesAsync();

        return Ok(report);
    }

    public sealed class SaveRequest
    {
        public string Code { get; set; } = "";
    }

    /// <summary>Допустимые типы вопросов режима «Предскажи следующий шаг».</summary>
    private static readonly HashSet<string> PredictQuestionTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "compare", "variable", "line", "return",
    };

    public sealed class PredictRequest
    {
        public string QuestionType { get; set; } = "";
        public bool IsCorrect { get; set; }
    }

    /// <summary>
    /// Сохранить результат ответа студента в режиме «Предскажи следующий шаг»
    /// и вернуть накопленный счёт по этой задаче. Правильность ответа проверяется
    /// на клиенте по фактической трассе; сервер хранит только результат.
    /// </summary>
    [HttpPost("problems/{slug}/predict")]
    [Authorize(Roles = "Student")]
    public async Task<IActionResult> Predict(string slug, [FromBody] PredictRequest req)
    {
        var userId = GetUserId();
        if (userId is null) return Unauthorized();

        var p = await _db.Problems.FirstOrDefaultAsync(x => x.Slug == slug && !x.Archived);
        if (p is null) return NotFound();

        var questionType = (req.QuestionType ?? "").Trim().ToLowerInvariant();
        if (questionType.Length == 0 || questionType.Length > 40 || !PredictQuestionTypes.Contains(questionType))
        {
            return BadRequest(new { error = "Неизвестный тип вопроса предсказания." });
        }

        _db.PredictAttempts.Add(new PredictAttempt
        {
            UserId = userId.Value,
            ProblemId = p.Id,
            QuestionType = questionType,
            IsCorrect = req.IsCorrect,
        });
        await _db.SaveChangesAsync();

        var total = await _db.PredictAttempts
            .CountAsync(a => a.UserId == userId && a.ProblemId == p.Id);
        var correct = await _db.PredictAttempts
            .CountAsync(a => a.UserId == userId && a.ProblemId == p.Id && a.IsCorrect);

        return Ok(new PredictResponse
        {
            Score = new PredictScoreView { Correct = correct, Total = total },
        });
    }

    [HttpPost("problems/{slug}/save")]
    public async Task<IActionResult> Save(string slug, [FromBody] SaveRequest req)
    {
        var userId = GetUserId();
        if (userId is null) return Unauthorized();
        var p = await _db.Problems.FirstOrDefaultAsync(x => x.Slug == slug && !x.Archived);
        if (p is null) return NotFound();

        var saved = await _db.SavedSolutions.FirstOrDefaultAsync(s => s.UserId == userId && s.ProblemId == p.Id);
        if (saved is null)
        {
            _db.SavedSolutions.Add(new SavedSolution { UserId = userId.Value, ProblemId = p.Id, Code = req.Code });
        }
        else
        {
            saved.Code = req.Code;
            saved.UpdatedAt = DateTime.UtcNow;
        }
        await _db.SaveChangesAsync();
        return Ok(new { success = true });
    }

    [HttpGet("problems/{slug}/submissions")]
    public async Task<IActionResult> Submissions(string slug)
    {
        var userId = GetUserId();
        if (userId is null) return Unauthorized();
        var p = await _db.Problems.FirstOrDefaultAsync(x => x.Slug == slug && !x.Archived);
        if (p is null) return NotFound();

        var subsRaw = await _db.Submissions
            .Where(s => s.UserId == userId && s.ProblemId == p.Id)
            .OrderByDescending(s => s.CreatedAt)
            .Take(50)
            .ToListAsync();
        var subs = subsRaw.Select(s => new
        {
            s.Id,
            s.Status,
            s.StatusMessage,
            s.PassedCount,
            s.TotalCount,
            score = s.ScoreJson is null ? null : DeserializeScore(s.ScoreJson)?.Total,
            s.NeedsReview,
            s.CreatedAt,
        }).ToList();
        return Ok(subs);
    }

    [HttpGet("me/progress")]
    public async Task<IActionResult> Progress()
    {
        var userId = GetUserId();
        if (userId is null) return Unauthorized();

        var problems = await _db.Problems.Where(p => !p.Archived).OrderBy(p => p.Order).ToListAsync();
        var result = new List<object>();
        foreach (var p in problems)
        {
            var subs = await _db.Submissions
                .Where(s => s.UserId == userId && s.ProblemId == p.Id)
                .ToListAsync();
            int? best = null;
            foreach (var s in subs)
            {
                var sc = s.ScoreJson is null ? null : DeserializeScore(s.ScoreJson);
                if (sc is not null && (best is null || sc.Total > best)) best = sc.Total;
            }
            result.Add(new
            {
                p.Slug,
                status = await _problems.GetStatusAsync(userId.Value, p.Id),
                score = best,
                attempts = subs.Count,
            });
        }
        return Ok(result);
    }

    public sealed class BenchmarkRequest
    {
        public string Slug { get; set; } = "";
        public List<string> Codes { get; set; } = new();
        public List<int> Sizes { get; set; } = new();
    }

    [HttpPost("benchmark")]
    public async Task<IActionResult> Benchmark([FromBody] BenchmarkRequest req)
    {
        var p = await _db.Problems.FirstOrDefaultAsync(x => x.Slug == req.Slug);
        if (p is null) return NotFound();
        var seed = ProblemService.ToTaskSeed(p);
        var report = await _benchmark.RunAsync(seed, req.Codes, req.Sizes);
        return Ok(report);
    }

    private static ScoreResult? DeserializeScore(string json)
    {
        try { return JsonSerializer.Deserialize<ScoreResult>(json); }
        catch { return null; }
    }

    /// <summary>
    /// Задачи, видимые студенту: если у его группы есть активное занятие —
    /// только задачи этого занятия (в порядке занятия); иначе — все неархивные.
    /// </summary>
    private async Task<List<(Problem Problem, bool IsMandatory)>> LoadVisibleProblemsAsync(int? userId)
    {
        var now = DateTime.UtcNow;

        Session? activeSession = null;
        if (userId is not null)
        {
            var groupId = await _db.Users
                .Where(u => u.Id == userId)
                .Select(u => u.GroupId)
                .FirstOrDefaultAsync();
            if (groupId is not null)
            {
                activeSession = await _db.Sessions
                    .Where(s => s.GroupId == groupId && s.StartTime <= now && s.EndTime >= now)
                    .OrderByDescending(s => s.StartTime)
                    .ThenByDescending(s => s.Id)
                    .FirstOrDefaultAsync();
            }
        }

        if (activeSession is not null)
        {
            var rows = await _db.SessionProblems
                .Where(sp => sp.SessionId == activeSession.Id)
                .Include(sp => sp.Problem)
                .OrderBy(sp => sp.Order)
                .ThenBy(sp => sp.Id)
                .ToListAsync();
            return rows
                .Where(sp => sp.Problem is not null && !sp.Problem.Archived)
                .Select(sp => (sp.Problem!, sp.IsMandatory))
                .ToList();
        }

        var all = await _db.Problems
            .Where(p => !p.Archived)
            .OrderBy(p => p.Order)
            .ThenBy(p => p.Id)
            .ToListAsync();
        return all.Select(p => (p, false)).ToList();
    }

    private int? GetUserId()
    {
        var v = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(v, out var id) ? id : null;
    }
}
