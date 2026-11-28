using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace AlgoLab.Tests;

public sealed class ApiFactory : WebApplicationFactory<AlgoLab.Web.Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"algolab-it-{Guid.NewGuid():N}.db");
        builder.UseSetting("ConnectionStrings:Default", $"Data Source={dbPath}");
    }
}

public class ApiIntegrationTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public ApiIntegrationTests(ApiFactory factory) => _factory = factory;

    private async Task<HttpClient> LoginStudent()
    {
        var client = _factory.CreateClient();
        var resp = await client.PostAsJsonAsync("/api/auth/login", new { joinCode = "DEMO123", fullName = "Тестовый Студент" });
        resp.EnsureSuccessStatusCode();
        return client;
    }

    [Fact]
    public async Task Catalog_Has15Problems()
    {
        var client = await LoginStudent();
        var list = await client.GetFromJsonAsync<JsonElement>("/api/problems");
        Assert.Equal(15, list.GetArrayLength());
    }

    [Fact]
    public async Task LinearSearch_Check_Accepted()
    {
        var client = await LoginStudent();
        const string code = "public static int LinearSearch(int[] array, int target)\n{\n    for (int i = 0; i < array.Length; i++)\n        if (array[i] == target) return i;\n    return -1;\n}\n";
        var check = await client.PostAsJsonAsync("/api/problems/linear-search/check", new { code });
        check.EnsureSuccessStatusCode();
        var report = JsonDocument.Parse(await check.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal("Accepted", report.GetProperty("status").GetString());
        Assert.True(report.GetProperty("passedCount").GetInt32() >= 20);
    }

    [Fact]
    public async Task Run_WithTrace_ProducesEvents()
    {
        var client = await LoginStudent();
        const string code = "public static int LinearSearch(int[] array, int target)\n{\n    for (int i = 0; i < array.Length; i++)\n        if (array[i] == target) return i;\n    return -1;\n}\n";
        var run = await client.PostAsJsonAsync("/api/problems/linear-search/run", new { code, inputJson = "[[5,3,1,4],3]", trace = true });
        run.EnsureSuccessStatusCode();
        var result = JsonDocument.Parse(await run.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal("Accepted", result.GetProperty("status").GetString());
        Assert.Equal("1", result.GetProperty("resultJson").GetString());
        Assert.True(result.GetProperty("trace").GetArrayLength() > 0);
    }

    [Fact]
    public async Task Teacher_Login_And_Dashboard()
    {
        var client = _factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new { username = "teacher", password = "teacher123" });
        login.EnsureSuccessStatusCode();
        var dash = await client.GetAsync("/api/teacher/dashboard");
        dash.EnsureSuccessStatusCode();
        var d = JsonDocument.Parse(await dash.Content.ReadAsStringAsync()).RootElement;
        Assert.True(d.GetProperty("problems").GetArrayLength() == 15);
    }
}
