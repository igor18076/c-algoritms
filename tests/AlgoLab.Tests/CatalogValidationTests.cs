using AlgoLab.Core.Tasks;

namespace AlgoLab.Tests;

public class CatalogValidationTests
{
    [Fact]
    public void Catalog_Has15Tasks_EachWithAtLeast20Tests()
    {
        var tasks = AlgoLab.Data.Catalog.TaskCatalog.GetAll();
        Assert.Equal(15, tasks.Count);

        foreach (var t in tasks)
        {
            Assert.False(string.IsNullOrWhiteSpace(t.ReferenceSolution), $"{t.Slug}: нет эталонного решения");
            Assert.False(string.IsNullOrWhiteSpace(t.StarterCode), $"{t.Slug}: нет заготовки");
            Assert.True(t.Tests.Count >= 20, $"{t.Slug}: всего {t.Tests.Count} тестов (нужно >= 20)");
            Assert.True(t.Tests.Count(x => x.IsPublic) >= 1, $"{t.Slug}: нет открытых тестов");
            Assert.True(t.Tests.Count(x => x.Category == "Edge") >= 1, $"{t.Slug}: нет граничных тестов");
            Assert.True(t.Tests.All(x => string.IsNullOrEmpty(x.ExpectedJson)), $"{t.Slug}: ExpectedJson должен вычисляться сервером");
        }
    }

    [Fact]
    public void Catalog_SlugsAreUnique()
    {
        var tasks = AlgoLab.Data.Catalog.TaskCatalog.GetAll();
        var slugs = tasks.Select(t => t.Slug).ToList();
        Assert.Equal(slugs.Count, slugs.Distinct().Count());
    }
}
