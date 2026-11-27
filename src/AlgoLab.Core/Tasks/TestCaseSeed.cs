using System.Text.Json.Serialization;

namespace AlgoLab.Core.Tasks;

/// <summary>Набор тестовых данных для задачи.</summary>
public sealed class TestCaseSeed
{
    /// <summary>Короткое имя (для отображения и диагностики).</summary>
    [JsonPropertyName("name")] public string Name { get; set; } = "";

    /// <summary>Открытый ли тест (виден студенту с ожидаемым результатом).</summary>
    [JsonPropertyName("isPublic")] public bool IsPublic { get; set; }

    /// <summary>Категория: Normal / Edge / Random / Large.</summary>
    [JsonPropertyName("category")] public string Category { get; set; } = "Normal";

    /// <summary>Входные данные как JSON-массив аргументов метода, напр. [[3,1,2], 2].</summary>
    [JsonPropertyName("inputJson")] public string InputJson { get; set; } = "[]";

    /// <summary>Ожидаемый результат (возврат либо итоговое состояние массива для void).</summary>
    [JsonPropertyName("expectedJson")] public string ExpectedJson { get; set; } = "null";

    /// <summary>Крупный тест: запускается без визуализации в режиме производительности.</summary>
    [JsonPropertyName("isLarge")] public bool IsLarge { get; set; }
}
