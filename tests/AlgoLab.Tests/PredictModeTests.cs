using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using AlgoLab.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace AlgoLab.Tests;

/// <summary>
/// Режим «Предскажи следующий шаг»: сохранение проверенного ответа,
/// накопленный счёт студента и агрегированная статистика преподавателя.
/// </summary>
public class PredictModeTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public PredictModeTests(ApiFactory factory) => _factory = factory;

    private async Task<HttpClient> LoginStudent(string fullName)
    {
        var client = _factory.CreateClient();
        var resp = await client.PostAsJsonAsync("/api/auth/login", new { joinCode = "DEMO123", fullName });
        resp.EnsureSuccessStatusCode();
        var body = JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement;
        Assert.True(body.GetProperty("success").GetBoolean(), "Не удалось войти студентом.");
        return client;
    }

    private async Task<HttpClient> LoginTeacher()
    {
        var client = _factory.CreateClient();
        var resp = await client.PostAsJsonAsync("/api/auth/login", new { username = "teacher", password = "teacher123" });
        resp.EnsureSuccessStatusCode();
        var body = JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement;
        Assert.True(body.GetProperty("success").GetBoolean(), "Не удалось войти преподавателем.");
        return client;
    }

    [Fact]
    public async Task Predict_SavesAttempt_And_ReturnsScore()
    {
        const string student = "Студент Предсказаний 1";
        var client = await LoginStudent(student);

        var first = await client.PostAsJsonAsync("/api/problems/linear-search/predict",
            new { questionType = "compare", isCorrect = true });
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var firstBody = JsonDocument.Parse(await first.Content.ReadAsStringAsync()).RootElement;
        var firstScore = firstBody.GetProperty("score");
        Assert.Equal(1, firstScore.GetProperty("correct").GetInt32());
        Assert.Equal(1, firstScore.GetProperty("total").GetInt32());

        var second = await client.PostAsJsonAsync("/api/problems/linear-search/predict",
            new { questionType = "variable", isCorrect = false });
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        var secondScore = JsonDocument.Parse(await second.Content.ReadAsStringAsync())
            .RootElement.GetProperty("score");
        Assert.Equal(1, secondScore.GetProperty("correct").GetInt32());
        Assert.Equal(2, secondScore.GetProperty("total").GetInt32());

        // Попытки действительно сохранены в БД с привязкой к студенту и задаче.
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var attempts = await db.PredictAttempts
            .AsNoTracking()
            .Where(a => a.User!.FullName == student)
            .ToListAsync();
        Assert.Equal(2, attempts.Count);
        Assert.Single(attempts, a => a.QuestionType == "compare" && a.IsCorrect);
        Assert.Single(attempts, a => a.QuestionType == "variable" && !a.IsCorrect);
        Assert.All(attempts, a => Assert.NotEqual(0, a.ProblemId));
    }

    [Fact]
    public async Task Predict_RejectsUnknownQuestionType()
    {
        var client = await LoginStudent("Студент Предсказаний 2");
        var resp = await client.PostAsJsonAsync("/api/problems/linear-search/predict",
            new { questionType = "telepathy", isCorrect = true });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task TeacherPredict_ReturnsAggregatedStatistics()
    {
        const string student = "Студент Предсказаний 3";
        var studentClient = await LoginStudent(student);
        await studentClient.PostAsJsonAsync("/api/problems/linear-search/predict",
            new { questionType = "line", isCorrect = true });
        await studentClient.PostAsJsonAsync("/api/problems/linear-search/predict",
            new { questionType = "return", isCorrect = false });
        await studentClient.PostAsJsonAsync("/api/problems/binary-search/predict",
            new { questionType = "compare", isCorrect = true });

        var teacher = await LoginTeacher();
        var resp = await teacher.GetAsync("/api/teacher/predict");
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);

        var root = JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement;

        // Общие метрики: как минимум наши три ответа.
        var totals = root.GetProperty("totals");
        Assert.True(totals.GetProperty("total").GetInt32() >= 3);
        Assert.True(totals.GetProperty("correct").GetInt32() >= 2);
        Assert.True(totals.GetProperty("studentCount").GetInt32() >= 1);
        Assert.True(totals.GetProperty("problemCount").GetInt32() >= 2);
        var totalAccuracy = totals.GetProperty("accuracy").GetDouble();
        Assert.InRange(totalAccuracy, 0, 1);

        // Строка «студент × задача» с точностью 50% по linear-search.
        var rows = root.GetProperty("rows").EnumerateArray().ToList();
        var row = rows.Single(r =>
            r.GetProperty("studentName").GetString() == student &&
            r.GetProperty("problemSlug").GetString() == "linear-search");
        Assert.Equal(2, row.GetProperty("total").GetInt32());
        Assert.Equal(1, row.GetProperty("correct").GetInt32());
        Assert.Equal(0.5, row.GetProperty("accuracy").GetDouble(), 3);

        var byStudent = root.GetProperty("byStudent").EnumerateArray().ToList();
        var studentRow = byStudent.Single(r => r.GetProperty("studentName").GetString() == student);
        Assert.Equal(3, studentRow.GetProperty("total").GetInt32());
        Assert.Equal(2, studentRow.GetProperty("correct").GetInt32());

        var byProblem = root.GetProperty("byProblem").EnumerateArray().ToList();
        Assert.Contains(byProblem, r => r.GetProperty("problemSlug").GetString() == "binary-search");
    }

    [Fact]
    public async Task Student_CannotAccessTeacherPredictStatistics()
    {
        var student = await LoginStudent("Студент Предсказаний 4");
        var resp = await student.GetAsync("/api/teacher/predict");
        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
    }

    [Fact]
    public async Task Teacher_CannotSubmitPredictAnswers()
    {
        var teacher = await LoginTeacher();
        var resp = await teacher.PostAsJsonAsync("/api/problems/linear-search/predict",
            new { questionType = "compare", isCorrect = true });
        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
    }
}
