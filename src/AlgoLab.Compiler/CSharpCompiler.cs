using System.Reflection;
using System.Runtime.Loader;
using AlgoLab.Core.Execution;
using AlgoLab.Core.Tasks;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace AlgoLab.Compiler;

/// <summary>
/// Компилятор пользовательского C#-кода с инструментированием на базе Roslyn.
/// Формирует окружение для исполнения заданного метода, проверяет подмножество C#
/// и ограничения самостоятельности, инструментирует код и выдаёт сборку в памяти.
/// </summary>
public sealed class CSharpCompiler
{
    private static readonly Lazy<IReadOnlyList<MetadataReference>> References = new(BuildReferences);

    private static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.Latest);

    public CompilationResult Compile(TaskSeed task, string userCode, CompilerOptions? options = null)
    {
        options ??= new CompilerOptions();
        var result = new CompilationResult();

        // 1. Исходное дерево пользователя (для валидации и подсчёта смещения строк).
        var originalTree = CSharpSyntaxTree.ParseText(userCode, ParseOptions);
        var originalRoot = originalTree.GetRoot();

        // 2. Обёртка в пространство имён и класс.
        var wrapped = SourceWrapper.Wrap(userCode, out _, out var members);
        var tree = CSharpSyntaxTree.ParseText(wrapped, ParseOptions);
        var root = (CompilationUnitSyntax)tree.GetRoot();

        // 3. Проверка подмножества C# (по исходному коду пользователя).
        var subset = SubsetValidator.Validate(originalRoot);
        foreach (var msg in subset)
        {
            result.Diagnostics.Add(new CompileDiagnostic
            {
                Severity = "Error",
                Message = msg,
                Code = "UNSUPPORTED",
                IsError = true,
            });
        }

        if (members.Count == 0 || members.Any(m => m is not MethodDeclarationSyntax))
        {
            result.Diagnostics.Add(new CompileDiagnostic
            {
                Severity = "Error",
                Message = "Код должен содержать только статические методы (без объявления классов и Main).",
                Code = "BAD_STRUCTURE",
                IsError = true,
            });
        }

        // 4. Сборка компиляции и семантической модели.
        var compilation = CSharpCompilation.Create(
            "AlgoLab.UserCode",
            new[] { tree },
            References.Value,
            new CSharpCompilationOptions(
                OutputKind.DynamicallyLinkedLibrary,
                optimizationLevel: OptimizationLevel.Release,
                allowUnsafe: false,
                nullableContextOptions: NullableContextOptions.Disable));

        var model = compilation.GetSemanticModel(tree);

        // 5. Поиск и проверка сигнатуры требуемого метода.
        var method = root.DescendantNodes().OfType<MethodDeclarationSyntax>()
            .FirstOrDefault(m => m.Identifier.Text == task.MethodName);

        if (method is null)
        {
            result.Diagnostics.Add(new CompileDiagnostic
            {
                Severity = "Error",
                Message = $"Не найден метод «{task.MethodSignature}». Проверьте имя и сигнатуру.",
                Code = "METHOD_MISSING",
                IsError = true,
            });
        }
        else if (!SignatureMatches(task, method))
        {
            result.Diagnostics.Add(new CompileDiagnostic
            {
                Severity = "Error",
                Line = method.GetLocation().GetLineSpan().StartLinePosition.Line + 1,
                Column = method.GetLocation().GetLineSpan().StartLinePosition.Character + 1,
                Message = $"Сигнатура метода не совпадает с требуемой: {task.MethodSignature}.",
                Code = "METHOD_SIGNATURE",
                IsError = true,
            });
        }
        else if (!method.Modifiers.Any(m => m.IsKind(SyntaxKind.StaticKeyword)))
        {
            result.Diagnostics.Add(new CompileDiagnostic
            {
                Severity = "Error",
                Line = method.GetLocation().GetLineSpan().StartLinePosition.Line + 1,
                Column = method.GetLocation().GetLineSpan().StartLinePosition.Character + 1,
                Message = "Метод должен быть объявлен как static.",
                Code = "METHOD_NOT_STATIC",
                IsError = true,
            });
        }

        // 6. Смещение строк (из-за обёртки) — нужно для корректных номеров в диагностике.
        var firstOrigLine = SourceWrapper.FirstMemberEditorLine(userCode);
        var firstWrapped = root.DescendantNodes().OfType<MethodDeclarationSyntax>().FirstOrDefault();
        int offset = 0;
        if (firstWrapped is not null)
        {
            offset = firstWrapped.GetLocation().GetLineSpan().StartLinePosition.Line - firstOrigLine;
        }

        // 7. Контроль самостоятельности и белый список API (семантическая модель).
        if (options.EnforceIndependence)
        {
            foreach (var inv in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
            {
                var symbol = model.GetSymbolInfo(inv).Symbol as IMethodSymbol;
                if (symbol is not null && IsBannedMethod(symbol))
                {
                    var loc = inv.GetLocation().GetLineSpan().StartLinePosition;
                    result.Violations.Add($"Строка {Math.Max(1, loc.Line + 1 - offset)}: использование «{symbol.Name}» запрещено — реализуйте алгоритм вручную.");
                }
            }
            foreach (var apiViolation in ApiWhitelist.Validate(model, root, offset))
            {
                result.Violations.Add(apiViolation);
                // Белый список API — блокирующая проверка (код не исполняется), в отличие от
                // эвристик самостоятельности.
                result.Diagnostics.Add(new CompileDiagnostic
                {
                    Severity = "Error",
                    Message = apiViolation,
                    Code = "API_NOT_ALLOWED",
                    IsError = true,
                });
            }
        }

        if (result.Diagnostics.Any(d => d.IsError))
        {
            result.Success = false;
            return result;
        }

        // 8. Инструментирование.
        SyntaxNode finalTree = root;
        if (options.Instrumentation != InstrumentationLevel.None)
        {
            finalTree = Instrumenter.Instrument(root, model, options.Instrumentation, options.RecordLines, offset);
            finalTree = finalTree.NormalizeWhitespace();
            result.InstrumentedCode = finalTree.ToFullString();
        }

        // 9. Эмиссия сборки.
        var emitCompilation = compilation.ReplaceSyntaxTree(tree, CSharpSyntaxTree.ParseText(finalTree.ToFullString(), ParseOptions));
        using var ms = new MemoryStream();
        var emitResult = emitCompilation.Emit(ms);
        if (!emitResult.Success)
        {
            foreach (var diag in emitResult.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error))
            {
                result.Diagnostics.Add(ToDiagnostic(diag, offset));
            }
            result.Success = false;
            return result;
        }

        result.Assembly = ms.ToArray();
        result.Success = true;
        return result;
    }

    /// <summary>Компилирует код без проверки самостоятельности (для эталонных решений и замеров).</summary>
    public CompilationResult CompilePlain(string code, InstrumentationLevel level = InstrumentationLevel.None)
    {
        var wrapped = SourceWrapper.Wrap(code, out _, out _);
        var tree = CSharpSyntaxTree.ParseText(wrapped, ParseOptions);
        var root = (CompilationUnitSyntax)tree.GetRoot();
        var compilation = CSharpCompilation.Create(
            "AlgoLab.UserCode",
            new[] { tree },
            References.Value,
            new CSharpCompilationOptions(
                OutputKind.DynamicallyLinkedLibrary,
                optimizationLevel: OptimizationLevel.Release,
                allowUnsafe: false,
                nullableContextOptions: NullableContextOptions.Disable));

        if (level != InstrumentationLevel.None)
        {
            var model = compilation.GetSemanticModel(tree);
            var offset = 0;
            var first = root.DescendantNodes().OfType<MethodDeclarationSyntax>().FirstOrDefault();
            if (first is not null)
            {
                offset = first.GetLocation().GetLineSpan().StartLinePosition.Line; // для эталона строки не важны
            }
            var instrumented = Instrumenter.Instrument(root, model, level, recordLines: false, lineOffset: offset);
            instrumented = instrumented.NormalizeWhitespace();
            compilation = compilation.ReplaceSyntaxTree(tree, CSharpSyntaxTree.ParseText(instrumented.ToFullString(), ParseOptions));
        }

        using var ms = new MemoryStream();
        var emit = compilation.Emit(ms);
        var res = new CompilationResult { Success = emit.Success, Assembly = emit.Success ? ms.ToArray() : null };
        foreach (var d in emit.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error))
        {
            res.Diagnostics.Add(ToDiagnostic(d, 0));
        }
        return res;
    }

    private static bool SignatureMatches(TaskSeed task, MethodDeclarationSyntax m)
    {
        if (!ArgMapper.TypeMatches(task.ReturnType, m.ReturnType.ToString())) return false;
        var expected = task.Parameters;
        var actual = m.ParameterList.Parameters;
        if (expected.Count != actual.Count) return false;
        for (int i = 0; i < expected.Count; i++)
        {
            if (!ArgMapper.TypeMatches(expected[i].Type, actual[i].Type?.ToString() ?? "")) return false;
        }
        return true;
    }

    private static bool IsBannedMethod(IMethodSymbol m)
    {
        var name = m.Name;
        var containing = m.ContainingType?.ToDisplayString() ?? "";
        bool relevant =
            containing == "System.Array" ||
            containing == "System.Linq.Enumerable" ||
            containing == "System.Linq.Queryable" ||
            containing.StartsWith("System.Collections.Generic.List") ||
            containing.StartsWith("System.Collections.Generic.Dictionary") ||
            containing.StartsWith("System.Collections.Generic.Sorted");
        if (!relevant) return false;

        string[] banned =
        {
            "Sort", "BinarySearch", "IndexOf", "LastIndexOf", "Reverse", "FindIndex", "FindLastIndex",
            "OrderBy", "OrderByDescending", "Order", "Min", "Max", "Contains", "Distinct", "Sum",
            "Average", "First", "Last", "ElementAt", "FirstOrDefault", "LastOrDefault",
        };
        return banned.Contains(name);
    }

    private static CompileDiagnostic ToDiagnostic(Diagnostic d, int offset)
    {
        var span = d.Location.GetLineSpan();
        var line = span.StartLinePosition.Line + 1;
        return new CompileDiagnostic
        {
            Severity = d.Severity.ToString(),
            Line = Math.Max(1, line - offset),
            Column = span.StartLinePosition.Character + 1,
            Message = d.GetMessage(),
            Code = d.Id,
            IsError = d.Severity == DiagnosticSeverity.Error,
        };
    }

    private static IReadOnlyList<MetadataReference> BuildReferences()
    {
        var refs = new List<MetadataReference>();
        var tpa = (string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES");
        if (!string.IsNullOrEmpty(tpa))
        {
            foreach (var path in tpa!.Split(Path.PathSeparator))
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                    refs.Add(MetadataReference.CreateFromFile(path));
            }
        }
        var coreAssembly = typeof(AlgoLab.Core.Tracing.Tracer).Assembly.Location;
        refs.Add(MetadataReference.CreateFromFile(coreAssembly));
        return refs;
    }
}

/// <summary>
/// Вычисление эталонных результатов (для генерации ожидаемых значений тестов на сервере).
/// Загружает эталонную реализацию в отдельный собираемый контекст и исполняет в текущем процессе —
/// только доверенный код, написанный разработчиком приложения.
/// </summary>
public static class ReferenceEvaluator
{
    private static readonly CSharpCompiler Compiler = new();

    public static object? Evaluate(TaskSeed task, string inputJson)
    {
        var code = task.ReferenceSolution;
        var compiled = Compiler.CompilePlain(code, InstrumentationLevel.None);
        if (!compiled.Success || compiled.Assembly is null)
        {
            var err = compiled.Diagnostics.FirstOrDefault()?.Message ?? "неизвестная ошибка";
            throw new InvalidOperationException($"Эталонная реализация «{task.Slug}» не компилируется: {err}");
        }

        var alc = new CollectibleLoadContext();
        try
        {
            using var ms = new MemoryStream(compiled.Assembly);
            var asm = alc.LoadFromStream(ms);
            var type = asm.GetType($"{SourceWrapper.Namespace}.{SourceWrapper.ClassName}")
                ?? throw new InvalidOperationException($"Тип решения «{task.Slug}» не найден.");
            var method = type.GetMethod(task.MethodName, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static)
                ?? throw new InvalidOperationException($"Метод «{task.MethodName}» не найден в эталоне «{task.Slug}».");

            var paramTypes = task.Parameters.Select(p => p.Type).ToList();
            var args = ArgMapper.MapArgs(inputJson, paramTypes);
            var ret = method.Invoke(null, args);

            // Для void результатом считается итоговое состояние первого int[]-аргумента.
            if (ArgMapper.TypeMatches(task.ReturnType, "void"))
            {
                var arrArg = args.FirstOrDefault(a => a is int[]);
                return arrArg is int[] arr ? (int[])arr.Clone() : null;
            }
            return ret;
        }
        finally
        {
            alc.Unload();
        }
    }

    private sealed class CollectibleLoadContext : AssemblyLoadContext
    {
        public CollectibleLoadContext() : base(isCollectible: true) { }
        protected override Assembly? Load(AssemblyName assemblyName) => null;
    }
}
