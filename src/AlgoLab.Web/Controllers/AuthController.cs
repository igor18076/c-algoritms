using System.Security.Claims;
using AlgoLab.Data;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Web.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
    private readonly AppDbContext _db;

    public AuthController(AppDbContext db) => _db = db;

    public sealed class LoginRequest
    {
        public string? JoinCode { get; set; }
        public string? FullName { get; set; }
        public string? Username { get; set; }
        public string? Password { get; set; }
    }

    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] LoginRequest req)
    {
        if (!string.IsNullOrWhiteSpace(req.JoinCode))
        {
            var code = req.JoinCode.Trim().ToUpperInvariant();
            var group = await _db.Groups.Include(g => g.Users)
                .FirstOrDefaultAsync(g => g.JoinCode == code);
            if (group is null)
                return Ok(new { success = false, error = "Неверный код группы." });

            var fullName = req.FullName?.Trim();
            if (string.IsNullOrWhiteSpace(fullName))
                return Ok(new { success = false, error = "Введите ФИО." });

            var user = group.Users.FirstOrDefault(u => u.FullName == fullName);
            if (user is null)
            {
                user = new User { FullName = fullName, Role = UserRole.Student, GroupId = group.Id };
                _db.Users.Add(user);
                await _db.SaveChangesAsync();
            }
            await SignInAsync(user);
            return Ok(new { success = true, role = "Student", fullName = user.FullName, groupName = group.Name });
        }

        if (!string.IsNullOrWhiteSpace(req.Username))
        {
            var user = await _db.Users.FirstOrDefaultAsync(u =>
                u.Username == req.Username && u.Role == UserRole.Teacher);
            if (user is null || !PasswordHasher.Verify(req.Password ?? "", user.PasswordHash ?? ""))
                return Ok(new { success = false, error = "Неверный логин или пароль." });

            await SignInAsync(user);
            return Ok(new { success = true, role = "Teacher", fullName = user.FullName, groupName = (string?)null });
        }

        return Ok(new { success = false, error = "Укажите код группы (студент) или логин (преподаватель)." });
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Ok(new { success = true });
    }

    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var id = GetUserId();
        if (id is null) return Ok(new { role = (string?)null, fullName = (string?)null, groupName = (string?)null });

        var user = await _db.Users.Include(u => u.Group).FirstOrDefaultAsync(u => u.Id == id);
        if (user is null) return Ok(new { role = (string?)null, fullName = (string?)null, groupName = (string?)null });

        return Ok(new
        {
            role = user.Role.ToString(),
            fullName = user.FullName,
            groupName = user.Group?.Name,
        });
    }

    private async Task SignInAsync(User user)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.FullName),
            new(ClaimTypes.Role, user.Role.ToString()),
        };
        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        await HttpContext.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    }

    private int? GetUserId()
    {
        var v = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(v, out var id) ? id : null;
    }
}
