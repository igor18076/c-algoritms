using AlgoLab.Data;
using AlgoLab.Execution;
using AlgoLab.Web.Services;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using System.Text.Json.Serialization;

namespace AlgoLab.Web;

public class Program
{
    public static async Task Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);

        builder.Services.AddControllers()
            .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
        builder.Services.AddScoped<ProblemService>();
        builder.Services.AddDbContext<AppDbContext>(o =>
            o.UseSqlite(builder.Configuration.GetConnectionString("Default") ?? "Data Source=algolab.db"));

        builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(o =>
            {
                o.Cookie.Name = "algolab.auth";
                o.LoginPath = "/";
                o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
                o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
            });
        builder.Services.AddAuthorization();

        // Изолированное исполнение пользовательского кода.
        var limits = builder.Configuration.GetSection("Execution").Get<ExecutionLimits>() ?? new ExecutionLimits();
        var runnerDll = Path.Combine(AppContext.BaseDirectory, "AlgoLab.Runner.dll");
        if (!File.Exists(runnerDll))
        {
            runnerDll = Path.Combine(Directory.GetCurrentDirectory(), "AlgoLab.Runner.dll");
        }
        builder.Services.AddSingleton(limits);
        builder.Services.AddSingleton(new SolutionTester(limits, runnerDll));
        builder.Services.AddSingleton(new BenchmarkRunner(limits, runnerDll));

        var app = builder.Build();

        // Миграция и заполнение БД.
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.MigrateAsync();
            var cfg = builder.Configuration;

            // Безопасность: не использовать стандартный пароль преподавателя в эксплуатации.
            var teacherUsername = cfg["Teacher:Username"] ?? "teacher";
            var teacherPassword = cfg["Teacher:Password"];
            if (string.IsNullOrEmpty(teacherPassword))
            {
                teacherPassword = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(8));
                app.Logger.LogWarning(
                    "Переменная TEACHER_PASSWORD не задана — сгенерирован случайный пароль преподавателя (логин: {Username}): {Password}",
                    teacherUsername, teacherPassword);
            }
            else if (teacherPassword == "teacher123")
            {
                app.Logger.LogWarning("Используется стандартный пароль преподавателя. Смените его через TEACHER_PASSWORD в эксплуатации.");
            }

            await DbSeeder.SeedAsync(
                db,
                teacherUsername,
                teacherPassword,
                cfg["Teacher:Name"] ?? "Преподаватель");
        }

        app.UseDefaultFiles();
        app.UseStaticFiles();
        app.UseRouting();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapControllers();
        app.MapFallbackToFile("index.html");

        await app.RunAsync();
    }
}
