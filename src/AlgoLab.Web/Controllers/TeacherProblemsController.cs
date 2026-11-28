using System.Text.Json;
using System.Text.RegularExpressions;
using AlgoLab.Core.Contracts;
using AlgoLab.Core.Tasks;
using AlgoLab.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Web.Controllers;

/// <summary>Управление заданиями (CRUD + архивирование) — только для преподавателя.</summary>
[ApiController]
[Route("api/teacher/problems")]
[Authorize(Roles = "Teacher")]
public class TeacherProblemsController : ControllerBase
{
    private static readonly Regex SlugPattern = new("^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$", RegexOptions.Compiled);

    private readonly AppDbContext _db;

    public TeacherProblemsController(AppDbContext db) => _db = db;

    /// <summary>Список заданий для редактора (с тестами и эталонным решением).</summary>
    [HttpGet]
    public async Task<IActionResult> List()
    {
        var problems = await _db.Problems
            .Include(p => p.Tests)
            .OrderBy(p => p.Order)
            .ThenBy(p => p.Id)
            .ToListAsync();
        return Ok(problems.Select(ToEditorView).ToList());
    }

    /// <summary>Создание задания. Тело — TaskSeed (все поля задания + tests[]).</summary>
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] TaskSeed seed)
    {
        var error = Validate(seed, out var slug);
        if (error is not null) return BadRequest(new { error });

        if (await _db.Problems.AnyAsync(p => p.Slug == slug))
            return Conflict(new { error = $"Задание со slug «{slug}» уже существует." });

        var problem = new Problem();
        ApplySeed(problem, seed, slug);
        if (problem.Order <= 0)
            problem.Order = (await _db.Problems.MaxAsync(p => (int?)p.Order) ?? 0) + 1;

        _db.Problems.Add(problem);
        await _db.SaveChangesAsync();
        return Ok(ToEditorView(problem));
    }

    /// <summary>Редактирование задания. Slug можно изменить (поле slug в теле).</summary>
    [HttpPut("{slug}")]
    public async Task<IActionResult> Update(string slug, [FromBody] TaskSeed seed)
    {
        var problem = await _db.Problems
            .Include(p => p.Tests)
            .FirstOrDefaultAsync(p => p.Slug == slug);
        if (problem is null) return NotFound(new { error = $"Задание «{slug}» не найдено." });

        var error = Validate(seed, out var newSlug);
        if (error is not null) return BadRequest(new { error });

        if (newSlug != slug && await _db.Problems.AnyAsync(p => p.Slug == newSlug))
            return Conflict(new { error = $"Задание со slug «{newSlug}» уже существует." });

        var order = problem.Order;
        ApplySeed(problem, seed, newSlug);
        if (seed.Order > 0) order = seed.Order;
        problem.Order = order;

        await _db.SaveChangesAsync();
        return Ok(ToEditorView(problem));
    }

    public sealed class ArchiveRequest
    {
        public bool Archived { get; set; }
    }

    /// <summary>Архивировать (archived=true) или восстановить (archived=false) задание.</summary>
    [HttpPost("{slug}/archive")]
    public async Task<IActionResult> Archive(string slug, [FromBody] ArchiveRequest req)
    {
        var problem = await _db.Problems
            .Include(p => p.Tests)
            .FirstOrDefaultAsync(p => p.Slug == slug);
        if (problem is null) return NotFound(new { error = $"Задание «{slug}» не найдено." });

        problem.Archived = req.Archived;
        await _db.SaveChangesAsync();
        return Ok(ToEditorView(problem));
    }

    // ---------- маппинг ----------

    private static string? Validate(TaskSeed seed, out string slug)
    {
        slug = (seed.Slug ?? "").Trim();
        if (slug.Length == 0)
            return "Укажите slug задания.";
        if (!SlugPattern.IsMatch(slug))
            return "Slug может содержать только латинские буквы, цифры, дефис и подчёркивание (до 100 символов).";
        if (string.IsNullOrWhiteSpace(seed.Title))
            return "Укажите название задания.";
        if (string.IsNullOrWhiteSpace(seed.MethodName))
            return "Укажите имя метода (methodName).";
        if (string.IsNullOrWhiteSpace(seed.ReturnType))
            return "Укажите тип возвращаемого значения (returnType).";

        foreach (var p in seed.Parameters ?? new List<MethodParameter>())
        {
            if (string.IsNullOrWhiteSpace(p.Name) || string.IsNullOrWhiteSpace(p.Type))
                return "У каждого параметра метода должны быть заданы имя и тип.";
        }

        if (seed.Tests is null || seed.Tests.Count == 0)
            return "Добавьте хотя бы один тест.";

        for (int i = 0; i < seed.Tests.Count; i++)
        {
            var t = seed.Tests[i];
            if (!IsJson(t.InputJson))
                return $"Тест №{i + 1}: inputJson — некорректный JSON.";
            if (!IsJson(t.ExpectedJson))
                return $"Тест №{i + 1}: expectedJson — некорректный JSON.";
        }
        return null;
    }

    private static bool IsJson(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return false;
        try
        {
            using var _ = JsonDocument.Parse(value);
            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static void ApplySeed(Problem problem, TaskSeed seed, string slug)
    {
        problem.Slug = slug;
        problem.Order = seed.Order;
        problem.Title = seed.Title.Trim();
        problem.Level = seed.Level;
        problem.Category = seed.Category;
        problem.Description = seed.Description ?? "";
        problem.FormalStatement = seed.FormalStatement ?? "";
        problem.InputFormat = seed.InputFormat ?? "";
        problem.OutputFormat = seed.OutputFormat ?? "";
        problem.Constraints = seed.Constraints ?? "";
        problem.Examples = seed.Examples ?? "";
        problem.MethodSignature = seed.MethodSignature ?? "";
        problem.MethodName = seed.MethodName.Trim();
        problem.ReturnType = string.IsNullOrWhiteSpace(seed.ReturnType) ? "void" : seed.ReturnType.Trim();
        problem.ParametersJson = JsonSerializer.Serialize(seed.Parameters ?? new List<MethodParameter>());
        problem.StarterCode = seed.StarterCode ?? "";
        problem.Complexity = string.IsNullOrWhiteSpace(seed.Complexity) ? null : seed.Complexity.Trim();
        problem.HintsJson = JsonSerializer.Serialize(seed.Hints ?? new List<string>());
        problem.Visualization = string.IsNullOrWhiteSpace(seed.Visualization) ? "{}" : seed.Visualization;
        problem.ReferenceSolution = seed.ReferenceSolution ?? "";

        // Полная замена набора тестов.
        problem.Tests.Clear();
        int index = 0;
        foreach (var t in seed.Tests ?? new List<TestCaseSeed>())
        {
            index++;
            problem.Tests.Add(new TestCase
            {
                Name = string.IsNullOrWhiteSpace(t.Name) ? $"Тест {index}" : t.Name.Trim(),
                IsPublic = t.IsPublic,
                Category = string.IsNullOrWhiteSpace(t.Category) ? "Normal" : t.Category.Trim(),
                InputJson = t.InputJson,
                ExpectedJson = t.ExpectedJson,
                IsLarge = t.IsLarge,
            });
        }
    }

    private static ProblemEditorView ToEditorView(Problem p)
    {
        return new ProblemEditorView
        {
            Id = p.Id,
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
            Parameters = Parse<List<MethodParameter>>(p.ParametersJson) ?? new(),
            StarterCode = p.StarterCode,
            Complexity = p.Complexity,
            Hints = Parse<List<string>>(p.HintsJson) ?? new(),
            Visualization = p.Visualization,
            ReferenceSolution = p.ReferenceSolution,
            Archived = p.Archived,
            Tests = p.Tests.OrderBy(t => t.Id).Select(t => new TestCaseEditorView
            {
                Id = t.Id,
                Name = t.Name,
                IsPublic = t.IsPublic,
                Category = t.Category,
                InputJson = t.InputJson,
                ExpectedJson = t.ExpectedJson,
                IsLarge = t.IsLarge,
            }).ToList(),
        };
    }

    private static T? Parse<T>(string json) where T : class
    {
        try { return JsonSerializer.Deserialize<T>(json); }
        catch (JsonException) { return null; }
    }
}
