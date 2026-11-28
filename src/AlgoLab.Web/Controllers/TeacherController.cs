using System.Text;
using System.Text.Json;
using AlgoLab.Core.Contracts;
using AlgoLab.Core.Execution;
using AlgoLab.Data;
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

    public TeacherController(AppDbContext db, ProblemService problems)
    {
        _db = db;
        _problems = problems;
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
            CreatedAt = s.CreatedAt,
        });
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
