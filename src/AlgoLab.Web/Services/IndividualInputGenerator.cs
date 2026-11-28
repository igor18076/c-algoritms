using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AlgoLab.Core.Tasks;

namespace AlgoLab.Web.Services;

/// <summary>
/// Генерация индивидуальных наборов входных данных для студента.
/// Воспроизводимо: одинаковые (студент, занятие, задача) дают одинаковый набор.
/// Детерминированный seed — через SHA-256, без зависимости от рандомизации процесса.
/// </summary>
public static class IndividualInputGenerator
{
    public static string Generate(TaskSeed task, int studentId, int problemId, int? sessionId)
    {
        var rand = new Random(StableSeed($"{studentId}:{sessionId}:{problemId}:{task.Slug}"));
        return task.MethodName switch
        {
            "BinarySearch" => Search(rand, sorted: true),
            "LinearSearch" or "CountOccurrences" => Search(rand, sorted: false),
            "FindMin" or "FindMax" => SingleArray(rand, 8),
            "ReverseArray" => SingleArray(rand, 9),
            "BubbleSort" or "SelectionSort" or "InsertionSort" or "ShellSort"
                or "QuickSort" or "MergeSort" or "HeapSort" => SingleArray(rand, 10),
            "RemoveDuplicates" => SortedWithDuplicates(rand),
            "MergeSorted" => TwoSortedArrays(rand),
            _ => SingleArray(rand, 8),
        };
    }

    private static int StableSeed(string input)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return BitConverter.ToInt32(bytes, 0);
    }

    private static string Search(Random rand, bool sorted)
    {
        int n = rand.Next(6, 12);
        var arr = new int[n];
        for (int i = 0; i < n; i++) arr[i] = rand.Next(-10, 11);
        if (sorted) Array.Sort(arr);
        int target = arr[rand.Next(n)];
        return JsonSerializer.Serialize(new object[] { arr, target });
    }

    private static string SingleArray(Random rand, int n)
    {
        var arr = new int[n];
        for (int i = 0; i < n; i++) arr[i] = rand.Next(-20, 21);
        return JsonSerializer.Serialize(new object[] { arr });
    }

    private static string SortedWithDuplicates(Random rand)
    {
        int n = rand.Next(6, 12);
        var arr = new int[n];
        for (int i = 0; i < n; i++) arr[i] = rand.Next(0, 6);
        Array.Sort(arr);
        return JsonSerializer.Serialize(new object[] { arr });
    }

    private static string TwoSortedArrays(Random rand)
    {
        var a = new int[rand.Next(3, 7)];
        var b = new int[rand.Next(3, 7)];
        for (int i = 0; i < a.Length; i++) a[i] = rand.Next(-10, 11);
        for (int i = 0; i < b.Length; i++) b[i] = rand.Next(-10, 11);
        Array.Sort(a);
        Array.Sort(b);
        return JsonSerializer.Serialize(new object[] { a, b });
    }
}
