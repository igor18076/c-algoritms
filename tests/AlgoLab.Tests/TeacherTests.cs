using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace AlgoLab.Tests;

/// <summary>Изолированное приложение с отдельной БД для тестов функциональности преподавателя.</summary>
public sealed class TeacherApiFactory : WebApplicationFactory<AlgoLab.Web.Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"algolab-teacher-{Guid.NewGuid():N}.db");
        builder.UseSetting("ConnectionStrings:Default", $"Data Source={dbPath}");
    }
}

public class TeacherTests : IClassFixture<TeacherApiFactory>
{
    private readonly TeacherApiFactory _factory;

    public TeacherTests(TeacherApiFactory factory) => _factory = factory;

    // ---------- инфраструктура ----------

    private async Task<HttpClient> LoginTeacherAsync()
    {
        var client = _factory.CreateClient();
        var resp = await client.PostAsJsonAsync("/api/auth/login", new { username = "teacher", password = "teacher123" });
        resp.EnsureSuccessStatusCode();
        var body = await resp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("success").GetBoolean());
        return client;
    }

    private async Task<HttpClient> LoginStudentAsync(string joinCode, string fullName)
    {
        var client = _factory.CreateClient();
        var resp = await client.PostAsJsonAsync("/api/auth/login", new { joinCode, fullName });
        resp.EnsureSuccessStatusCode();
        var body = await resp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("success").GetBoolean(), "Не удалось войти студенту: " + body);
        return client;
    }

    private static async Task<(int Id, string JoinCode)> CreateGroupAsync(HttpClient teacher, string name)
    {
        var resp = await teacher.PostAsJsonAsync("/api/teacher/groups", new { name });
        resp.EnsureSuccessStatusCode();
        var group = await resp.Content.ReadFromJsonAsync<JsonElement>();
        return (group.GetProperty("id").GetInt32(), group.GetProperty("joinCode").GetString()!);
    }

    private static async Task<int> ProblemIdAsync(HttpClient teacher, string slug)
    {
        var list = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/problems");
        foreach (var p in list.EnumerateArray())
        {
            if (p.GetProperty("slug").GetString() == slug)
                return p.GetProperty("id").GetInt32();
        }
        throw new InvalidOperationException($"Задание «{slug}» не найдено");
    }

    private static bool ContainsSlug(JsonElement list, string slug) =>
        list.EnumerateArray().Any(p => p.GetProperty("slug").GetString() == slug);

    /// <summary>Полный TaskSeed для POST/PUT /api/teacher/problems.</summary>
    private static object NewProblemSeed(string slug, string title) => new
    {
        slug,
        order = 50,
        title,
        level = "Beginner",
        category = "Array",
        description = "Вернуть индекс первого вхождения target.",
        formalStatement = "Дан массив и число; найдите индекс первого вхождения.",
        inputFormat = "array — массив целых чисел; target — число.",
        outputFormat = "Индекс элемента или -1.",
        constraints = "0 <= array.Length <= 1000.",
        examples = "Вход: [1,2,3], 2. Выход: 1.",
        methodSignature = "public static int Echo(int[] array, int target)",
        methodName = "Echo",
        returnType = "int",
        parameters = new object[]
        {
            new { name = "array", type = "int[]" },
            new { name = "target", type = "int" },
        },
        starterCode = "public static int Echo(int[] array, int target)\n{\n    return -1;\n}",
        complexity = (string?)null,
        hints = new[] { "Проверяйте элементы по порядку." },
        visualization = "{\"mode\":\"bars\",\"arrayParam\":\"array\"}",
        referenceSolution = "public static int Echo(int[] array, int target)\n{\n    for (int i = 0; i < array.Length; i++) if (array[i] == target) return i;\n    return -1;\n}",
        tests = new object[]
        {
            new { name = "Открытый тест", isPublic = true, category = "Normal", inputJson = "[[1,2,3],2]", expectedJson = "1", isLarge = false },
            new { name = "Скрытый тест", isPublic = false, category = "Edge", inputJson = "[[1,2,3],9]", expectedJson = "-1", isLarge = false },
        },
    };

    private const string AcceptedLinearSearchCode =
        "public static int LinearSearch(int[] array, int target)\n{\n    for (int i = 0; i < array.Length; i++)\n        if (array[i] == target) return i;\n    return -1;\n}\n";

    private static async Task<int> CreateSubmissionAsync(HttpClient student, string slug, string code)
    {
        var check = await student.PostAsJsonAsync($"/api/problems/{slug}/check", new { code });
        check.EnsureSuccessStatusCode();
        var subs = await student.GetFromJsonAsync<JsonElement>($"/api/problems/{slug}/submissions");
        return subs.EnumerateArray().First().GetProperty("id").GetInt32();
    }

    // ---------- 1. Учебные группы ----------

    [Fact]
    public async Task CreateGroup_And_RotateCode()
    {
        var teacher = await LoginTeacherAsync();
        var (groupId, code) = await CreateGroupAsync(teacher, "Группа A-101");

        Assert.Equal(6, code.Length);
        Assert.All(code, c => Assert.True(char.IsLetterOrDigit(c), $"Код содержит недопустимый символ: {c}"));

        var groups = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/groups");
        var group = groups.EnumerateArray().First(g => g.GetProperty("id").GetInt32() == groupId);
        Assert.Equal("Группа A-101", group.GetProperty("name").GetString());
        Assert.Equal(0, group.GetProperty("studentCount").GetInt32());

        var rotate = await teacher.PostAsync($"/api/teacher/groups/{groupId}/rotate-code", null);
        rotate.EnsureSuccessStatusCode();
        var rotated = await rotate.Content.ReadFromJsonAsync<JsonElement>();
        var newCode = rotated.GetProperty("joinCode").GetString()!;
        Assert.Equal(6, newCode.Length);
        Assert.NotEqual(code, newCode);

        // Старый код перестал действовать.
        var oldClient = _factory.CreateClient();
        var oldLogin = await oldClient.PostAsJsonAsync("/api/auth/login", new { joinCode = code, fullName = "Студент Старого Кода" });
        var oldBody = await oldLogin.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(oldBody.GetProperty("success").GetBoolean());

        // Новый код действует.
        var newClient = await LoginStudentAsync(newCode, "Студент Нового Кода");
        var newBody = await newClient.GetFromJsonAsync<JsonElement>("/api/auth/me");
        Assert.Equal("Student", newBody.GetProperty("role").GetString());
        Assert.Equal("Группа A-101", newBody.GetProperty("groupName").GetString());

        var groupsAfter = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/groups");
        var groupAfter = groupsAfter.EnumerateArray().First(g => g.GetProperty("id").GetInt32() == groupId);
        Assert.Equal(1, groupAfter.GetProperty("studentCount").GetInt32());
    }

    // ---------- 2. Практические занятия ----------

    [Fact]
    public async Task SessionCreate_EditEnd_AndStudentSeesActiveSessionProblems()
    {
        var teacher = await LoginTeacherAsync();
        var (groupId, joinCode) = await CreateGroupAsync(teacher, "Группа занятий");
        int linearId = await ProblemIdAsync(teacher, "linear-search");
        int binaryId = await ProblemIdAsync(teacher, "binary-search");
        var now = DateTime.UtcNow;

        var create = await teacher.PostAsJsonAsync("/api/teacher/sessions", new
        {
            groupId,
            title = "Занятие по поиску",
            startTime = now.AddHours(-1),
            endTime = now.AddHours(2),
            problems = new object[]
            {
                new { problemId = linearId, isMandatory = true },
                new { problemId = binaryId, isMandatory = false },
            },
        });
        create.EnsureSuccessStatusCode();
        var session = await create.Content.ReadFromJsonAsync<JsonElement>();
        int sessionId = session.GetProperty("id").GetInt32();
        Assert.True(session.GetProperty("isActive").GetBoolean());
        Assert.Equal(2, session.GetProperty("problems").GetArrayLength());
        Assert.True(session.GetProperty("problems")[0].GetProperty("isMandatory").GetBoolean());
        Assert.False(session.GetProperty("problems")[1].GetProperty("isMandatory").GetBoolean());

        // Краткий список занятий.
        var list = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/sessions");
        var item = list.EnumerateArray().First(s => s.GetProperty("id").GetInt32() == sessionId);
        Assert.Equal("Группа занятий", item.GetProperty("groupName").GetString());
        Assert.Equal(2, item.GetProperty("problemCount").GetInt32());
        Assert.Equal(1, item.GetProperty("mandatoryCount").GetInt32());
        Assert.Equal(1, item.GetProperty("optionalCount").GetInt32());

        // Студент видит ровно задачи активного занятия (и признак обязательности).
        var student = await LoginStudentAsync(joinCode, "Студент Занятия");
        var visible = await student.GetFromJsonAsync<JsonElement>("/api/problems");
        Assert.Equal(2, visible.GetArrayLength());
        var first = visible.EnumerateArray().ElementAt(0);
        Assert.Equal("linear-search", first.GetProperty("slug").GetString());
        Assert.True(first.GetProperty("isMandatory").GetBoolean());
        var second = visible.EnumerateArray().ElementAt(1);
        Assert.Equal("binary-search", second.GetProperty("slug").GetString());
        Assert.False(second.GetProperty("isMandatory").GetBoolean());

        // Редактирование: время, название и набор задач.
        var update = await teacher.PutAsJsonAsync($"/api/teacher/sessions/{sessionId}", new
        {
            groupId,
            title = "Занятие (изменено)",
            startTime = now.AddHours(-2),
            endTime = now.AddHours(3),
            problems = new object[] { new { problemId = linearId, isMandatory = false } },
        });
        update.EnsureSuccessStatusCode();
        var updated = await update.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Занятие (изменено)", updated.GetProperty("title").GetString());
        Assert.Equal(1, updated.GetProperty("problems").GetArrayLength());
        Assert.False(updated.GetProperty("problems")[0].GetProperty("isMandatory").GetBoolean());

        // Досрочное завершение: endTime = now, занятие неактивно.
        var end = await teacher.PostAsync($"/api/teacher/sessions/{sessionId}/end", null);
        end.EnsureSuccessStatusCode();
        var ended = await end.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(ended.GetProperty("isActive").GetBoolean());
        Assert.True(ended.GetProperty("endTime").GetDateTime() <= DateTime.UtcNow.AddSeconds(1));

        // После завершения занятия студент снова видит все неархивные задачи.
        var afterEnd = await student.GetFromJsonAsync<JsonElement>("/api/problems");
        Assert.True(afterEnd.GetArrayLength() >= 15);
        Assert.True(ContainsSlug(afterEnd, "linear-search"));
        Assert.True(ContainsSlug(afterEnd, "bubble-sort"));
    }

    // ---------- 3. CRUD задания + архивация ----------

    [Fact]
    public async Task ProblemCreate_EditRename_Archive_AndStudentVisibility()
    {
        var teacher = await LoginTeacherAsync();

        var create = await teacher.PostAsJsonAsync("/api/teacher/problems", NewProblemSeed("custom-echo-task", "Пользовательская задача"));
        create.EnsureSuccessStatusCode();
        var created = await create.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("custom-echo-task", created.GetProperty("slug").GetString());
        Assert.False(created.GetProperty("archived").GetBoolean());
        Assert.Equal(2, created.GetProperty("tests").GetArrayLength());
        Assert.Contains("Echo", created.GetProperty("referenceSolution").GetString());

        // В редакторе задание видно с тестами (включая скрытые) и эталоном.
        var editor = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/problems");
        var editorItem = editor.EnumerateArray().First(p => p.GetProperty("slug").GetString() == "custom-echo-task");
        Assert.Equal("Echo", editorItem.GetProperty("methodName").GetString());
        Assert.Equal(2, editorItem.GetProperty("tests").GetArrayLength());
        Assert.Equal("Скрытый тест", editorItem.GetProperty("tests")[1].GetProperty("name").GetString());

        // Студент из группы без активного занятия видит неархивные задачи.
        var (_, joinCode) = await CreateGroupAsync(teacher, "Группа редактора");
        var student = await LoginStudentAsync(joinCode, "Студент Редактора");
        var visible = await student.GetFromJsonAsync<JsonElement>("/api/problems");
        Assert.True(ContainsSlug(visible, "custom-echo-task"));

        // Редактирование: смена названия и slug.
        var update = await teacher.PutAsJsonAsync("/api/teacher/problems/custom-echo-task", NewProblemSeed("custom-echo-task-v2", "Задача после редактирования"));
        update.EnsureSuccessStatusCode();
        var updated = await update.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("custom-echo-task-v2", updated.GetProperty("slug").GetString());
        Assert.Equal("Задача после редактирования", updated.GetProperty("title").GetString());

        var editorAfterUpdate = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/problems");
        Assert.True(ContainsSlug(editorAfterUpdate, "custom-echo-task-v2"));
        Assert.False(ContainsSlug(editorAfterUpdate, "custom-echo-task"));
        var updatedItem = editorAfterUpdate.EnumerateArray().First(p => p.GetProperty("slug").GetString() == "custom-echo-task-v2");
        Assert.Equal(2, updatedItem.GetProperty("tests").GetArrayLength()); // тесты заменены, а не добавлены повторно

        // Архивация: студент больше не видит задание.
        var archive = await teacher.PostAsJsonAsync("/api/teacher/problems/custom-echo-task-v2/archive", new { archived = true });
        archive.EnsureSuccessStatusCode();
        var archived = await archive.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(archived.GetProperty("archived").GetBoolean());

        var afterArchive = await student.GetFromJsonAsync<JsonElement>("/api/problems");
        Assert.False(ContainsSlug(afterArchive, "custom-echo-task-v2"));
        var archivedDetail = await student.GetAsync("/api/problems/custom-echo-task-v2");
        Assert.Equal(HttpStatusCode.NotFound, archivedDetail.StatusCode);

        // Восстановление: задание снова доступно студенту.
        var restore = await teacher.PostAsJsonAsync("/api/teacher/problems/custom-echo-task-v2/archive", new { archived = false });
        restore.EnsureSuccessStatusCode();
        var afterRestore = await student.GetFromJsonAsync<JsonElement>("/api/problems");
        Assert.True(ContainsSlug(afterRestore, "custom-echo-task-v2"));

        // Повторное создание с занятым slug — конфликт.
        var duplicate = await teacher.PostAsJsonAsync("/api/teacher/problems", NewProblemSeed("custom-echo-task-v2", "Дубль"));
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
    }

    // ---------- 4. Режим защиты решения ----------

    [Fact]
    public async Task VisualizeStudentSubmission_ReturnsExecutionWithTrace()
    {
        var student = await LoginStudentAsync("DEMO123", "Студент Защиты");
        int submissionId = await CreateSubmissionAsync(student, "linear-search", AcceptedLinearSearchCode);

        var teacher = await LoginTeacherAsync();
        var visualize = await teacher.PostAsJsonAsync(
            $"/api/teacher/submissions/{submissionId}/visualize",
            new { inputJson = "[[5,3,1,4],3]" });
        visualize.EnsureSuccessStatusCode();

        var result = await visualize.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Accepted", result.GetProperty("status").GetString());
        Assert.Equal("1", result.GetProperty("resultJson").GetString());
        Assert.True(result.GetProperty("trace").GetArrayLength() > 0, "Трасса должна содержать события");
        Assert.True(result.GetProperty("stats").GetProperty("events").GetInt32() > 0);

        var missing = await teacher.PostAsJsonAsync("/api/teacher/submissions/999999/visualize", new { inputJson = "[[1],1]" });
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task OralDefense_FlagIsSavedAndExposed()
    {
        var student = await LoginStudentAsync("DEMO123", "Студент Устной Защиты");
        int submissionId = await CreateSubmissionAsync(student, "linear-search", AcceptedLinearSearchCode);
        var teacher = await LoginTeacherAsync();

        var set = await teacher.PostAsJsonAsync($"/api/teacher/submissions/{submissionId}/oral-defense", new { required = true });
        set.EnsureSuccessStatusCode();
        var setBody = await set.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(setBody.GetProperty("needsOralDefense").GetBoolean());

        var view = await teacher.GetFromJsonAsync<JsonElement>($"/api/teacher/submissions/{submissionId}");
        Assert.True(view.GetProperty("needsOralDefense").GetBoolean());

        var unset = await teacher.PostAsJsonAsync($"/api/teacher/submissions/{submissionId}/oral-defense", new { required = false });
        unset.EnsureSuccessStatusCode();
        var unsetBody = await unset.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(unsetBody.GetProperty("needsOralDefense").GetBoolean());
    }

    // ---------- 5. Активность и сохранённый код ----------

    [Fact]
    public async Task Activity_And_StudentSavedCode_AreAvailable()
    {
        var teacher = await LoginTeacherAsync();
        var (_, joinCode) = await CreateGroupAsync(teacher, "Группа активности");
        var student = await LoginStudentAsync(joinCode, "Студент Активности");

        const string savedCode = "public static int LinearSearch(int[] array, int target)\n{\n    return 42;\n}\n";
        var save = await student.PostAsJsonAsync("/api/problems/linear-search/save", new { code = savedCode });
        save.EnsureSuccessStatusCode();

        // Сохранение попадает в ленту активности со студентом и задачей.
        var activity = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/activity?take=200");
        var saveItem = activity.GetProperty("saves").EnumerateArray().First(s =>
            s.GetProperty("studentName").GetString() == "Студент Активности" &&
            s.GetProperty("problemSlug").GetString() == "linear-search");
        int studentId = saveItem.GetProperty("studentId").GetInt32();

        var saved = await teacher.GetFromJsonAsync<JsonElement>($"/api/teacher/students/{studentId}/saved/linear-search");
        Assert.Equal(savedCode, saved.GetProperty("code").GetString());
        Assert.Equal("Студент Активности", saved.GetProperty("studentName").GetString());
        Assert.Equal("Линейный поиск", saved.GetProperty("problemTitle").GetString());

        // Попытка тоже видна в активности.
        var check = await student.PostAsJsonAsync("/api/problems/linear-search/check", new { code = savedCode });
        check.EnsureSuccessStatusCode();
        var activityAfter = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/activity?take=200");
        Assert.Contains(activityAfter.GetProperty("submissions").EnumerateArray(), s =>
            s.GetProperty("studentName").GetString() == "Студент Активности" &&
            s.GetProperty("problemSlug").GetString() == "linear-search");

        // Неизвестный студент / задача — 404.
        var missingStudent = await teacher.GetAsync("/api/teacher/students/999999/saved/linear-search");
        Assert.Equal(HttpStatusCode.NotFound, missingStudent.StatusCode);
        var missingProblem = await teacher.GetAsync($"/api/teacher/students/{studentId}/saved/no-such-task");
        Assert.Equal(HttpStatusCode.NotFound, missingProblem.StatusCode);
    }

    // ---------- 6. Ручная оценка и экспорт ----------

    [Fact]
    public async Task Review_And_ExportCsv_Work()
    {
        var student = await LoginStudentAsync("DEMO123", "Студент Оценки");
        int submissionId = await CreateSubmissionAsync(student, "linear-search", AcceptedLinearSearchCode);

        var beforeList = await student.GetFromJsonAsync<JsonElement>("/api/problems/linear-search/submissions");
        int beforeScore = beforeList.EnumerateArray().First().GetProperty("score").GetInt32();

        var teacher = await LoginTeacherAsync();
        var review = await teacher.PostAsJsonAsync($"/api/teacher/submissions/{submissionId}/review", new { readability = 10 });
        review.EnsureSuccessStatusCode();
        var reviewBody = await review.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(reviewBody.GetProperty("success").GetBoolean());

        var afterList = await student.GetFromJsonAsync<JsonElement>("/api/problems/linear-search/submissions");
        int afterScore = afterList.EnumerateArray().First().GetProperty("score").GetInt32();
        Assert.Equal(beforeScore + 10, afterScore);

        var export = await teacher.GetAsync("/api/teacher/export.csv");
        export.EnsureSuccessStatusCode();
        Assert.Contains("text/csv", export.Content.Headers.ContentType?.ToString() ?? "");
        var csv = await export.Content.ReadAsStringAsync();
        Assert.StartsWith("Студент;", csv.TrimStart('\uFEFF'));
        Assert.Contains("Студент Оценки", csv);

        var dash = await teacher.GetFromJsonAsync<JsonElement>("/api/teacher/dashboard");
        Assert.True(dash.GetProperty("problems").GetArrayLength() >= 15);
    }
}
