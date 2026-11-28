using System.Text;
using System.Text.Json;
using AlgoLab.Core.Contracts;
using AlgoLab.Core.Execution;
using AlgoLab.Data;
using AlgoLab.Execution;
using AlgoLab.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Web.Controllers;

[ApiController]
[Route("api/teacher")]
[Authorize(Roles = "Teacher")]
public class TeacherController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ProblemService _problems;
    private readonly SolutionTester _tester;

    public TeacherController(AppDbContext db, ProblemService problems, SolutionTester tester)
    {
        _db = db;
        _problems = problems;
        _tester = tester;
    }

    [HttpGet("dashboard")]
    public async Task<IActionResult> Dashboard()
    {
        var students = await _db.Users.Where(u => u.Role == UserRole.Student).OrderBy(u => u.FullName).ToListAsync();
        var problems = await _db.Problems.OrderBy(p => p.Order).ToListAsync();
        var submissions = await _db.Submissions.ToListAsync();
        var ratingEnabled = await _db.Sessions.AnyAsync(s => s.ShowRating) || !await _db.Sessions.AnyAsync();

        var rows = new List<StudentRow>();
        int solvedCount = 0, acceptedCount = 0, errorCount = 0;

        foreach (var student in students)
        {
            var row = new StudentRow { StudentId = student.Id, StudentName = student.FullName };
            foreach (var p in problems)
            {
                var subs = submissions.Where(s => s.UserId == student.Id && s.ProblemId == p.Id).ToList();
                var status = await _problems.GetStatusAsync(student.Id, p.Id);
                int? score = null;
                int? lastSubmissionId = null;
                foreach (var s in subs)
                {
                    var sc = s.ScoreJson is null ? null : DeserializeScore(s.ScoreJson);
                    if (sc is not null && (score is null || sc.Total > score)) score = sc.Total;
                    if (s.Status == ExecutionStatus.Accepted) acceptedCount++;
                    else if (s.Status != ExecutionStatus.Accepted) errorCount++;
                    if (lastSubmissionId is null || s.Id > lastSubmissionId) lastSubmissionId = s.Id;
                }
                if (status == CellStatus.Solved) solvedCount++;
                row.Cells.Add(new Cell { Slug = p.Slug, Status = status, Attempts = subs.Count, Score = score, LastSubmissionId = lastSubmissionId });
            }
            rows.Add(row);
        }

        return Ok(new DashboardView
        {
            StudentCount = students.Count,
            SolvedCount = solvedCount,
            AcceptedCount = acceptedCount,
            ErrorCount = errorCount,
            RatingEnabled = ratingEnabled,
            Problems = problems.Select(p => new ProblemCell { Slug = p.Slug, Title = p.Title, Order = p.Order }).ToList(),
            Rows = rows,
        });
    }

    [HttpGet("submissions/{id:int}")]
    public async Task<IActionResult> Submission(int id)
    {
        var s = await _db.Submissions
            .Include(x => x.User)
            .Include(x => x.Problem)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (s is null) return NotFound();

        return Ok(new SubmissionView
        {
            Id = s.Id,
            StudentName = s.User?.FullName ?? "?",
            ProblemSlug = s.Problem?.Slug ?? "",
            ProblemTitle = s.Problem?.Title ?? "",
            Code = s.Code,
            Status = s.Status,
            StatusMessage = s.StatusMessage,
            ReportJson = s.ReportJson,
            TraceJson = s.TraceJson,
            NeedsReview = s.NeedsReview,
            NeedsOralDefense = s.NeedsOralDefense,
            CreatedAt = s.CreatedAt,
        });
    }

    public sealed class VisualizeRequest
    {
        /// <summary>JSON-массив аргументов метода (как в /api/problems/{slug}/run).</summary>
        public string InputJson { get; set; } = "[]";
    }

    /// <summary>
    /// Режим защиты решения: прогнать код конкретной попытки студента на выбранных
    /// входных данных с полной трассировкой и вернуть <see cref="ExecutionResult"/>.
    /// </summary>
    [HttpPost("submissions/{id:int}/visualize")]
    public async Task<IActionResult> Visualize(int id, [FromBody] VisualizeRequest req)
    {
        var s = await _db.Submissions
            .Include(x => x.Problem)
            .ThenInclude(p => p!.Tests)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (s?.Problem is null) return NotFound(new { error = "Попытка не найдена." });

        var seed = ProblemService.ToTaskSeed(s.Problem);
        var input = string.IsNullOrWhiteSpace(req.InputJson) ? "[]" : req.InputJson;
        var result = await _tester.RunAsync(seed, s.Code, input, trace: true);
        return Ok(result);
    }

    public sealed class OralDefenseRequest
    {
        public bool Required { get; set; }
    }

    /// <summary>Назначить/снять устную защиту для попытки.</summary>
    [HttpPost("submissions/{id:int}/oral-defense")]
    public async Task<IActionResult> OralDefense(int id, [FromBody] OralDefenseRequest req)
    {
        var s = await _db.Submissions.FirstOrDefaultAsync(x => x.Id == id);
        if (s is null) return NotFound(new { error = "Попытка не найдена." });

        s.NeedsOralDefense = req.Required;
        await _db.SaveChangesAsync();
        return Ok(new { success = true, needsOralDefense = s.NeedsOralDefense });
    }

    public sealed class ReviewRequest
    {
        public int? Readability { get; set; }
        public int? Algorithm { get; set; }
    }

    [HttpPost("submissions/{id:int}/review")]
    public async Task<IActionResult> Review(int id, [FromBody] ReviewRequest req)
    {
        var s = await _db.Submissions.FirstOrDefaultAsync(x => x.Id == id);
        if (s is null) return NotFound();

        var score = s.ScoreJson is null ? new ScoreResult() : (DeserializeScore(s.ScoreJson) ?? new ScoreResult());
        if (req.Readability is int r) score.Readability = r;
        if (req.Algorithm is int a) score.Algorithm = a;
        score.Total = score.Correctness + score.Algorithm + score.Efficiency + (score.Readability ?? 0);
        s.ScoreJson = JsonSerializer.Serialize(score);
        s.NeedsReview = false;
        await _db.SaveChangesAsync();
        return Ok(new { success = true });
    }

    [HttpGet("export.csv")]
    public async Task<IActionResult> ExportCsv()
    {
        var students = await _db.Users.Where(u => u.Role == UserRole.Student).OrderBy(u => u.FullName).ToListAsync();
        var problems = await _db.Problems.OrderBy(p => p.Order).ToListAsync();
        var submissions = await _db.Submissions.ToListAsync();

        var sb = new StringBuilder();
        sb.Append("Студент;");
        sb.AppendJoin(';', problems.Select(p => p.Title));
        sb.AppendLine(";Решено");

        foreach (var student in students)
        {
            sb.Append(student.FullName.Replace(';', ',')).Append(';');
            int solved = 0;
            foreach (var p in problems)
            {
                var status = await _problems.GetStatusAsync(student.Id, p.Id);
                if (status == CellStatus.Solved) solved++;
                sb.Append(StatusShort(status)).Append(';');
            }
            sb.AppendLine(solved.ToString());
        }

        var csv = sb.ToString();
        // UTF-8 с BOM для корректного отображения кириллицы в Excel.
        var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(csv)).ToArray();
        return File(bytes, "text/csv; charset=utf-8", "algolab-results.csv");
    }

    /// <summary>Текущая активность: последние попытки и сохранения студентов.</summary>
    [HttpGet("activity")]
    public async Task<IActionResult> Activity([FromQuery] int take = 50)
    {
        take = Math.Clamp(take, 1, 200);

        var submissions = await _db.Submissions
            .AsNoTracking()
            .Include(s => s.User)
            .Include(s => s.Problem)
            .OrderByDescending(s => s.CreatedAt)
            .ThenByDescending(s => s.Id)
            .Take(take)
            .ToListAsync();

        var saves = await _db.SavedSolutions
            .AsNoTracking()
            .Include(s => s.User)
            .Include(s => s.Problem)
            .OrderByDescending(s => s.UpdatedAt)
            .Take(take)
            .ToListAsync();

        return Ok(new TeacherActivityView
        {
            Submissions = submissions.Select(s => new ActivitySubmissionView
            {
                Id = s.Id,
                StudentId = s.UserId,
                StudentName = s.User?.FullName ?? "?",
                ProblemSlug = s.Problem?.Slug ?? "",
                ProblemTitle = s.Problem?.Title ?? "",
                Status = s.Status,
                StatusMessage = s.StatusMessage,
                PassedCount = s.PassedCount,
                TotalCount = s.TotalCount,
                NeedsReview = s.NeedsReview,
                NeedsOralDefense = s.NeedsOralDefense,
                CreatedAt = s.CreatedAt,
            }).ToList(),
            Saves = saves.Select(s => new ActivitySavedSolutionView
            {
                StudentId = s.UserId,
                StudentName = s.User?.FullName ?? "?",
                ProblemSlug = s.Problem?.Slug ?? "",
                ProblemTitle = s.Problem?.Title ?? "",
                UpdatedAt = s.UpdatedAt,
            }).ToList(),
        });
    }

    /// <summary>
    /// Статистика режима «Предскажи следующий шаг»: точность по студентам и задачам,
    /// сводные срезы и общие метрики. Правильность ответов фиксируется на клиенте
    /// по фактической трассе, поэтому сервер агрегирует уже проверенные результаты.
    /// </summary>
    [HttpGet("predict")]
    public async Task<IActionResult> Predict()
    {
        var attempts = await _db.PredictAttempts
            .AsNoTracking()
            .Include(a => a.User)
            .Include(a => a.Problem)
            .ToListAsync();

        var rows = attempts
            .GroupBy(a => (a.UserId, a.ProblemId))
            .Select(g =>
            {
                var total = g.Count();
                var correct = g.Count(a => a.IsCorrect);
                var first = g.First();
                return new PredictStatRowView
                {
                    StudentId = first.UserId,
                    StudentName = first.User?.FullName ?? "?",
                    ProblemSlug = first.Problem?.Slug ?? "",
                    ProblemTitle = first.Problem?.Title ?? "",
                    Total = total,
                    Correct = correct,
                    Accuracy = Ratio(correct, total),
                };
            })
            .OrderBy(r => r.StudentName, StringComparer.CurrentCulture)
            .ThenBy(r => r.ProblemTitle, StringComparer.CurrentCulture)
            .ToList();

        var byStudent = attempts
            .GroupBy(a => a.UserId)
            .Select(g =>
            {
                var total = g.Count();
                var correct = g.Count(a => a.IsCorrect);
                return new PredictStudentRowView
                {
                    StudentId = g.Key,
                    StudentName = g.First().User?.FullName ?? "?",
                    Total = total,
                    Correct = correct,
                    Accuracy = Ratio(correct, total),
                };
            })
            .OrderBy(r => r.StudentName, StringComparer.CurrentCulture)
            .ToList();

        var byProblem = attempts
            .GroupBy(a => a.ProblemId)
            .Select(g =>
            {
                var total = g.Count();
                var correct = g.Count(a => a.IsCorrect);
                return new PredictProblemRowView
                {
                    ProblemSlug = g.First().Problem?.Slug ?? "",
                    ProblemTitle = g.First().Problem?.Title ?? "",
                    Total = total,
                    Correct = correct,
                    Accuracy = Ratio(correct, total),
                };
            })
            .OrderBy(r => r.ProblemTitle, StringComparer.CurrentCulture)
            .ToList();

        var totalAll = attempts.Count;
        var correctAll = attempts.Count(a => a.IsCorrect);

        return Ok(new TeacherPredictView
        {
            Rows = rows,
            ByStudent = byStudent,
            ByProblem = byProblem,
            Totals = new PredictTotalsView
            {
                Total = totalAll,
                Correct = correctAll,
                Accuracy = Ratio(correctAll, totalAll),
                StudentCount = attempts.Select(a => a.UserId).Distinct().Count(),
                ProblemCount = attempts.Select(a => a.ProblemId).Distinct().Count(),
            },
        });
    }

    private static double Ratio(int correct, int total) =>
        total == 0 ? 0 : Math.Round((double)correct / total, 4, MidpointRounding.AwayFromZero);

    /// <summary>Последний сохранённый код студента по задаче (для проверки преподавателем).</summary>
    [HttpGet("students/{id:int}/saved/{slug}")]
    public async Task<IActionResult> SavedCode(int id, string slug)
    {
        var student = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id);
        if (student is null) return NotFound(new { error = "Студент не найден." });

        var problem = await _db.Problems.AsNoTracking().FirstOrDefaultAsync(p => p.Slug == slug);
        if (problem is null) return NotFound(new { error = $"Задание «{slug}» не найдено." });

        var saved = await _db.SavedSolutions
            .AsNoTracking()
            .FirstOrDefaultAsync(s => s.UserId == id && s.ProblemId == problem.Id);

        return Ok(new SavedCodeView
        {
            StudentId = student.Id,
            StudentName = student.FullName,
            ProblemSlug = problem.Slug,
            ProblemTitle = problem.Title,
            Code = saved?.Code,
            UpdatedAt = saved?.UpdatedAt,
        });
    }

    [HttpPost("rating")]
    public async Task<IActionResult> Rating([FromBody] RatingRequest req)
    {
        var sessions = await _db.Sessions.ToListAsync();
        foreach (var s in sessions) s.ShowRating = req.Enabled;
        await _db.SaveChangesAsync();
        return Ok(new { success = true });
    }

    public sealed class RatingRequest
    {
        public bool Enabled { get; set; }
    }

    private static string StatusShort(CellStatus s) => s switch
    {
        CellStatus.Solved => "Решена",
        CellStatus.HasErrors => "Ошибки",
        CellStatus.InProgress => "В работе",
        _ => "Не начата",
    };

    private static ScoreResult? DeserializeScore(string json)
    {
        try { return JsonSerializer.Deserialize<ScoreResult>(json); }
        catch { return null; }
    }
}
