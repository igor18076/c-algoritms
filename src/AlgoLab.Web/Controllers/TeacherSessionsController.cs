using AlgoLab.Core.Contracts;
using AlgoLab.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Web.Controllers;

/// <summary>Практические занятия: создание, редактирование, досрочное завершение, просмотр.</summary>
[ApiController]
[Route("api/teacher/sessions")]
[Authorize(Roles = "Teacher")]
public class TeacherSessionsController : ControllerBase
{
    private readonly AppDbContext _db;

    public TeacherSessionsController(AppDbContext db) => _db = db;

    public sealed class SessionProblemRequest
    {
        public int ProblemId { get; set; }
        public bool IsMandatory { get; set; }
    }

    public sealed class SessionUpsertRequest
    {
        public int GroupId { get; set; }
        public string Title { get; set; } = "";
        public DateTime StartTime { get; set; }
        public DateTime EndTime { get; set; }
        public bool? ShowRating { get; set; }
        public List<SessionProblemRequest>? Problems { get; set; }
    }

    /// <summary>Создать занятие с набором задач (обязательные/дополнительные).</summary>
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] SessionUpsertRequest req)
    {
        var error = await ValidateAsync(req);
        if (error is not null) return BadRequest(new { error });

        var session = new Session
        {
            GroupId = req.GroupId,
            Title = req.Title.Trim(),
            StartTime = req.StartTime,
            EndTime = req.EndTime,
            ShowRating = req.ShowRating ?? true,
        };
        ApplyProblems(session, req.Problems ?? new List<SessionProblemRequest>());

        _db.Sessions.Add(session);
        await _db.SaveChangesAsync();
        return Ok(ToView((await LoadAsync(session.Id))!));
    }

    /// <summary>Редактировать занятие: время, набор задач, обязательные/дополнительные.</summary>
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, [FromBody] SessionUpsertRequest req)
    {
        var session = await _db.Sessions
            .Include(s => s.Problems)
            .FirstOrDefaultAsync(s => s.Id == id);
        if (session is null) return NotFound(new { error = "Занятие не найдено." });

        var error = await ValidateAsync(req);
        if (error is not null) return BadRequest(new { error });

        session.GroupId = req.GroupId;
        session.Title = req.Title.Trim();
        session.StartTime = req.StartTime;
        session.EndTime = req.EndTime;
        if (req.ShowRating is bool showRating) session.ShowRating = showRating;

        session.Problems.Clear();
        ApplyProblems(session, req.Problems ?? new List<SessionProblemRequest>());

        await _db.SaveChangesAsync();
        return Ok(ToView((await LoadAsync(id))!));
    }

    /// <summary>Досрочно завершить занятие (endTime = now).</summary>
    [HttpPost("{id:int}/end")]
    public async Task<IActionResult> End(int id)
    {
        var session = await _db.Sessions.FirstOrDefaultAsync(s => s.Id == id);
        if (session is null) return NotFound(new { error = "Занятие не найдено." });

        var now = DateTime.UtcNow;
        session.EndTime = now;
        if (session.StartTime > now) session.StartTime = now;
        await _db.SaveChangesAsync();

        return Ok(ToView((await LoadAsync(id))!));
    }

    /// <summary>Список занятий (краткие карточки).</summary>
    [HttpGet]
    public async Task<IActionResult> List()
    {
        var sessions = await _db.Sessions
            .Include(s => s.Group)
            .Include(s => s.Problems)
            .OrderByDescending(s => s.StartTime)
            .ThenByDescending(s => s.Id)
            .ToListAsync();

        return Ok(sessions.Select(ToSummary).ToList());
    }

    /// <summary>Детали занятия вместе с задачами и признаком обязательности.</summary>
    [HttpGet("{id:int}")]
    public async Task<IActionResult> Detail(int id)
    {
        var session = await LoadAsync(id);
        if (session is null) return NotFound(new { error = "Занятие не найдено." });
        return Ok(ToView(session));
    }

    // ---------- вспомогательные ----------

    private async Task<string?> ValidateAsync(SessionUpsertRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Title))
            return "Укажите название занятия.";
        if (req.StartTime == default || req.EndTime == default)
            return "Укажите время начала и окончания занятия.";
        if (req.EndTime <= req.StartTime)
            return "Время окончания должно быть позже времени начала.";
        if (!await _db.Groups.AnyAsync(g => g.Id == req.GroupId))
            return "Учебная группа не найдена.";

        var problems = req.Problems ?? new List<SessionProblemRequest>();
        var ids = problems.Select(p => p.ProblemId).ToList();
        if (ids.Any(id => id <= 0))
            return "Некорректный идентификатор задачи.";
        if (ids.Distinct().Count() != ids.Count)
            return "Задачи в занятии не должны повторяться.";

        if (ids.Count > 0)
        {
            var existing = await _db.Problems
                .Where(p => ids.Contains(p.Id))
                .Select(p => p.Id)
                .ToListAsync();
            var missing = ids.Except(existing).ToList();
            if (missing.Count > 0)
                return $"Задачи не найдены: {string.Join(", ", missing)}.";
        }
        return null;
    }

    private static void ApplyProblems(Session session, List<SessionProblemRequest> problems)
    {
        int order = 0;
        foreach (var p in problems)
        {
            session.Problems.Add(new SessionProblem
            {
                ProblemId = p.ProblemId,
                Order = order++,
                IsMandatory = p.IsMandatory,
            });
        }
    }

    private Task<Session?> LoadAsync(int id) => _db.Sessions
        .Include(s => s.Group)
        .Include(s => s.Problems)
        .ThenInclude(sp => sp.Problem)
        .FirstOrDefaultAsync(s => s.Id == id);

    private static bool IsActive(Session s)
    {
        var now = DateTime.UtcNow;
        return s.StartTime <= now && now <= s.EndTime;
    }

    private static SessionView ToView(Session s) => new()
    {
        Id = s.Id,
        GroupId = s.GroupId,
        GroupName = s.Group?.Name ?? "",
        Title = s.Title,
        StartTime = s.StartTime,
        EndTime = s.EndTime,
        IsActive = IsActive(s),
        ShowRating = s.ShowRating,
        Problems = s.Problems
            .OrderBy(sp => sp.Order)
            .ThenBy(sp => sp.Id)
            .Select(sp => new SessionProblemView
            {
                ProblemId = sp.ProblemId,
                Slug = sp.Problem?.Slug ?? "",
                Title = sp.Problem?.Title ?? "",
                Order = sp.Order,
                IsMandatory = sp.IsMandatory,
                Archived = sp.Problem?.Archived ?? false,
            })
            .ToList(),
    };

    private static SessionSummaryView ToSummary(Session s) => new()
    {
        Id = s.Id,
        GroupId = s.GroupId,
        GroupName = s.Group?.Name ?? "",
        Title = s.Title,
        StartTime = s.StartTime,
        EndTime = s.EndTime,
        IsActive = IsActive(s),
        ShowRating = s.ShowRating,
        ProblemCount = s.Problems.Count,
        MandatoryCount = s.Problems.Count(p => p.IsMandatory),
        OptionalCount = s.Problems.Count(p => !p.IsMandatory),
    };
}
