using System.Security.Cryptography;
using AlgoLab.Core.Contracts;
using AlgoLab.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Web.Controllers;

/// <summary>Учебные группы: создание, список, смена кода входа.</summary>
[ApiController]
[Route("api/teacher/groups")]
[Authorize(Roles = "Teacher")]
public class TeacherGroupsController : ControllerBase
{
    /// <summary>Алфавит без похожих символов (0/O, 1/I/L), чтобы код было легко читать.</summary>
    private const string CodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private const int CodeLength = 6;

    private readonly AppDbContext _db;

    public TeacherGroupsController(AppDbContext db) => _db = db;

    public sealed class CreateGroupRequest
    {
        public string Name { get; set; } = "";
    }

    /// <summary>Создать группу с автоматически сгенерированным кодом входа.</summary>
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateGroupRequest req)
    {
        var name = (req.Name ?? "").Trim();
        if (name.Length == 0)
            return BadRequest(new { error = "Укажите название группы." });

        var group = new Group
        {
            Name = name,
            JoinCode = await GenerateUniqueCodeAsync(),
        };
        _db.Groups.Add(group);
        await _db.SaveChangesAsync();

        return Ok(new GroupView
        {
            Id = group.Id,
            Name = group.Name,
            JoinCode = group.JoinCode,
            CreatedAt = group.CreatedAt,
            StudentCount = 0,
        });
    }

    /// <summary>Список групп с числом студентов.</summary>
    [HttpGet]
    public async Task<IActionResult> List()
    {
        var groups = await _db.Groups
            .Include(g => g.Users)
            .OrderBy(g => g.Name)
            .ThenBy(g => g.Id)
            .ToListAsync();

        return Ok(groups.Select(g => new GroupView
        {
            Id = g.Id,
            Name = g.Name,
            JoinCode = g.JoinCode,
            CreatedAt = g.CreatedAt,
            StudentCount = g.Users.Count(u => u.Role == UserRole.Student),
        }).ToList());
    }

    /// <summary>Сменить код входа группы (старый код перестаёт действовать).</summary>
    [HttpPost("{id:int}/rotate-code")]
    public async Task<IActionResult> RotateCode(int id)
    {
        var group = await _db.Groups.FirstOrDefaultAsync(g => g.Id == id);
        if (group is null) return NotFound(new { error = "Группа не найдена." });

        group.JoinCode = await GenerateUniqueCodeAsync(group.JoinCode);
        await _db.SaveChangesAsync();
        return Ok(new { id = group.Id, name = group.Name, joinCode = group.JoinCode });
    }

    private async Task<string> GenerateUniqueCodeAsync(string? exclude = null)
    {
        for (int attempt = 0; attempt < 100; attempt++)
        {
            var code = new string(Enumerable.Range(0, CodeLength)
                .Select(_ => CodeAlphabet[RandomNumberGenerator.GetInt32(CodeAlphabet.Length)])
                .ToArray());
            if (code == exclude) continue;
            if (!await _db.Groups.AnyAsync(g => g.JoinCode == code)) return code;
        }
        throw new InvalidOperationException("Не удалось сгенерировать уникальный код группы.");
    }
}
