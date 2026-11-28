using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace AlgoLab.Tests;

public sealed class E2EFactory : WebApplicationFactory<AlgoLab.Web.Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"algolab-e2e-{Guid.NewGuid():N}.db");
        builder.UseSetting("ConnectionStrings:Default", $"Data Source={dbPath}");
    }
}

/// <summary>
/// Сквозной сценарий раздела 7 ТЗ: преподаватель создаёт группу и занятие,
/// студент подключается и решает, преподаватель видит результат, трассировку и CSV.
/// </summary>
public class EndToEndScenarioTests : IClassFixture<E2EFactory>
{
    private readonly E2EFactory _factory;

    public EndToEndScenarioTests(E2EFactory factory) => _factory = factory;

    private static readonly string CorrectLinearSearch =
        "public static int LinearSearch(int[] array, int target)\n{\n    for (int i = 0; i < array.Length; i++)\n        if (array[i] == target) return i;\n    return -1;\n}\n";

    [Fact]
    public async Task FullScenario_TeacherCreatesSession_StudentSolves_TeacherReviews()
    {
        // 1. Преподаватель входит.
        var teacher = _factory.CreateClient();
        var tLogin = await teacher.PostAsJsonAsync("/api/auth/login", new { username = "teacher", password = "teacher123" });
        Assert.True((await ReadJson(tLogin)).GetProperty("success").GetBoolean());

        // 2. Находит задачу linear-search (id нужен для занятия).
        var problemsJson = await ReadJson(await teacher.GetAsync("/api/teacher/problems"));
        int linearSearchId = -1;
        foreach (var p in problemsJson.EnumerateArray())
            if (p.GetProperty("slug").GetString() == "linear-search") linearSearchId = p.GetProperty("id").GetInt32();
        Assert.True(linearSearchId > 0);

        // 3. Создаёт группу.
        var groupJson = await ReadJson(await teacher.PostAsJsonAsync("/api/teacher/groups", new { name = "E2E-группа" }));
        int groupId = groupJson.GetProperty("id").GetInt32();
        string joinCode = groupJson.GetProperty("joinCode").GetString()!;
        Assert.False(string.IsNullOrWhiteSpace(joinCode));

        // 4. Создаёт занятие с этой задачей.
        var sessionJson = await ReadJson(await teacher.PostAsJsonAsync("/api/teacher/sessions", new
        {
            groupId,
            title = "E2E занятие",
            startTime = DateTime.UtcNow.AddMinutes(-1),
            endTime = DateTime.UtcNow.AddHours(1),
            problems = new[] { new { problemId = linearSearchId, isMandatory = true } },
        }));
        Assert.True(sessionJson.GetProperty("id").GetInt32() > 0);

        // 5. Студент подключается по коду группы.
        var student = _factory.CreateClient();
        var sLogin = await ReadJson(await student.PostAsJsonAsync("/api/auth/login", new { joinCode, fullName = "E2E Студент" }));
        Assert.True(sLogin.GetProperty("success").GetBoolean());

        // 6. Студент видит задачу активного занятия.
        var studentProblems = await ReadJson(await student.GetAsync("/api/problems"));
        var seen = studentProblems.EnumerateArray().Select(x => x.GetProperty("slug").GetString()).ToList();
        Assert.Contains("linear-search", seen);

        // 7. Неверное решение → не Accepted.
        var wrong = await ReadJson(await student.PostAsJsonAsync("/api/problems/linear-search/check",
            new { code = "public static int LinearSearch(int[] array, int target)\n{\n    return -1;\n}\n" }));
        Assert.NotEqual("Accepted", wrong.GetProperty("status").GetString());

        // 8. Корректное решение → Accepted.
        var check = await ReadJson(await student.PostAsJsonAsync("/api/problems/linear-search/check", new { code = CorrectLinearSearch }));
        Assert.Equal("Accepted", check.GetProperty("status").GetString());

        // 9. Преподаватель видит результат на панели (студент + решённая задача + id попытки).
        var dash = await ReadJson(await teacher.GetAsync("/api/teacher/dashboard"));
        int? submissionId = null;
        bool studentRowFound = false;
        foreach (var row in dash.GetProperty("rows").EnumerateArray())
        {
            if (row.GetProperty("studentName").GetString() != "E2E Студент") continue;
            studentRowFound = true;
            foreach (var cell in row.GetProperty("cells").EnumerateArray())
            {
                if (cell.GetProperty("slug").GetString() == "linear-search")
                {
                    Assert.Equal("Solved", cell.GetProperty("status").GetString());
                    submissionId = cell.GetProperty("lastSubmissionId").GetInt32();
                }
            }
        }
        Assert.True(studentRowFound);
        Assert.NotNull(submissionId);

        // 10. Преподаватель открывает попытку и трассировку.
        var sub = await ReadJson(await teacher.GetAsync($"/api/teacher/submissions/{submissionId}"));
        Assert.Contains("LinearSearch", sub.GetProperty("code").GetString());
        var vis = await ReadJson(await teacher.PostAsJsonAsync($"/api/teacher/submissions/{submissionId}/visualize",
            new { inputJson = "[[5,3,1,4],3]" }));
        Assert.Equal("Accepted", vis.GetProperty("status").GetString());
        Assert.True(vis.GetProperty("trace").GetArrayLength() > 0);

        // 11. Экспорт CSV содержит студента.
        var csv = await teacher.GetStringAsync("/api/teacher/export.csv");
        Assert.Contains("E2E Студент", csv);
    }

    private static async Task<JsonElement> ReadJson(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        var text = await response.Content.ReadAsStringAsync();
        return JsonDocument.Parse(text).RootElement.Clone();
    }
}
