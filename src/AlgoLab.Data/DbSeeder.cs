using System.Text.Json;
using AlgoLab.Compiler;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;
using AlgoLab.Data.Catalog;
using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Data;

/// <summary>
/// Автоматическое заполнение БД: каталог задач (с вычислением ожидаемых результатов тестов
/// путём прогона эталонных решений), демонстрационная группа, учётная запись преподавателя.
/// </summary>
public static class DbSeeder
{
    public static async Task SeedAsync(AppDbContext db, string teacherUsername, string teacherPassword, string teacherName)
    {
        if (await db.Problems.AnyAsync())
            return; // уже заполнено

        var seeds = TaskCatalog.GetAll();
        var problemEntities = new List<Problem>();
        foreach (var seed in seeds)
        {
            var problem = new Problem
            {
                Slug = seed.Slug,
                Order = seed.Order,
                Title = seed.Title,
                Level = seed.Level,
                Category = seed.Category,
                Description = seed.Description,
                FormalStatement = seed.FormalStatement,
                InputFormat = seed.InputFormat,
                OutputFormat = seed.OutputFormat,
                Constraints = seed.Constraints,
                Examples = seed.Examples,
                MethodSignature = seed.MethodSignature,
                MethodName = seed.MethodName,
                ReturnType = seed.ReturnType,
                ParametersJson = JsonSerializer.Serialize(seed.Parameters),
                StarterCode = seed.StarterCode,
                Complexity = seed.Complexity,
                HintsJson = JsonSerializer.Serialize(seed.Hints),
                Visualization = seed.Visualization,
                ReferenceSolution = seed.ReferenceSolution,
            };

            foreach (var tc in seed.Tests)
            {
                string expected;
                try
                {
                    var result = ReferenceEvaluator.Evaluate(seed, tc.InputJson);
                    expected = ArgMapper.Jsonify(result);
                }
                catch (Exception ex)
                {
                    throw new InvalidOperationException(
                        $"Ошибка вычисления эталона «{seed.Slug}» тест «{tc.Name}»: {ex.Message}");
                }
                problem.Tests.Add(new TestCase
                {
                    Name = tc.Name,
                    IsPublic = tc.IsPublic,
                    Category = tc.Category,
                    InputJson = tc.InputJson,
                    ExpectedJson = expected,
                    IsLarge = tc.IsLarge,
                });
            }
            db.Problems.Add(problem);
            problemEntities.Add(problem);
        }

        // Демонстрационная учебная группа и пользователи.
        var group = new Group { Name = "Демонстрационная группа", JoinCode = "DEMO123" };
        db.Groups.Add(group);

        db.Users.Add(new User
        {
            FullName = teacherName,
            Role = UserRole.Teacher,
            Username = teacherUsername,
            PasswordHash = PasswordHasher.Hash(teacherPassword),
        });

        foreach (var name in new[] { "Иванов Иван", "Петров Пётр", "Сидорова Анна", "Козлов Дмитрий", "Морозова Елена" })
        {
            db.Users.Add(new User { FullName = name, Role = UserRole.Student, Group = group });
        }

        // Демонстрационное практическое занятие со всеми задачами.
        var session = new Session
        {
            Group = group,
            Title = "Практическое занятие: алгоритмы и структуры данных",
            StartTime = DateTime.UtcNow.AddHours(-1),
            EndTime = DateTime.UtcNow.AddDays(30),
            ShowRating = true,
        };
        int order = 0;
        foreach (var problem in problemEntities)
        {
            session.Problems.Add(new SessionProblem { Problem = problem, Order = order++, IsMandatory = true });
        }
        db.Sessions.Add(session);

        await db.SaveChangesAsync();
    }
}
