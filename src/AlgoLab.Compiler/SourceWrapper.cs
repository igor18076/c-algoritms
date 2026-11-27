using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace AlgoLab.Compiler;

/// <summary>
/// Оборачивает пользовательский код (набор статических методов) в пространство имён и класс.
/// Пользовательский код разбирается в контексте «члены класса», чтобы методы с модификаторами
/// (public/static) интерпретировались как методы, а не как локальные функции верхнеуровневых операторов.
/// </summary>
public static class SourceWrapper
{
    public const string Namespace = "AlgoLab.UserCode";
    public const string ClassName = "UserSolution";

    private static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.Latest);

    /// <summary>Возвращает обёрнутый исходный код и список методов пользователя.</summary>
    public static string Wrap(string userCode, out List<UsingDirectiveSyntax> usings, out List<MemberDeclarationSyntax> members)
    {
        // 1. Извлекаем using-директивы (допустимы только в начале кода).
        var probe = CSharpSyntaxTree.ParseText(userCode, ParseOptions).GetCompilationUnitRoot();
        usings = probe.Usings.ToList();
        var body = StripUsings(userCode, usings);

        // 2. Разбираем оставшийся код в контексте класса.
        var memberTree = CSharpSyntaxTree.ParseText("class __AlgoLabDummy {\n" + body + "\n}", ParseOptions)
            .GetCompilationUnitRoot();
        var cls = (ClassDeclarationSyntax)memberTree.Members[0];
        members = cls.Members.ToList();

        // 3. Формируем итоговый исходник (тело вставляется без изменений).
        var sb = new StringBuilder();
        sb.AppendLine("using System;");
        foreach (var u in usings)
        {
            sb.AppendLine(u.ToString());
        }
        sb.AppendLine($"namespace {Namespace}");
        sb.AppendLine("{");
        sb.AppendLine($"    public static class {ClassName}");
        sb.AppendLine("    {");
        sb.Append(body);
        sb.AppendLine();
        sb.AppendLine("    }");
        sb.AppendLine("}");
        return sb.ToString();
    }

    private static string StripUsings(string code, List<UsingDirectiveSyntax> usings)
    {
        if (usings.Count == 0) return code;
        var sb = new StringBuilder(code.Length);
        int pos = 0;
        foreach (var u in usings)
        {
            sb.Append(code, pos, u.FullSpan.Start - pos);
            pos = u.FullSpan.End;
        }
        sb.Append(code, pos, code.Length - pos);
        return sb.ToString();
    }

    /// <summary>Номер строки (1-based) первого метода в координатах редактора пользователя.</summary>
    public static int FirstMemberEditorLine(string userCode)
    {
        var probe = CSharpSyntaxTree.ParseText(userCode, ParseOptions).GetCompilationUnitRoot();
        var usings = probe.Usings.ToList();
        var body = StripUsings(userCode, usings);
        var memberTree = CSharpSyntaxTree.ParseText("class __AlgoLabDummy {\n" + body + "\n}", ParseOptions)
            .GetCompilationUnitRoot();
        var first = memberTree.DescendantNodes().OfType<MethodDeclarationSyntax>().FirstOrDefault();
        if (first is null) return 1;
        return first.GetLocation().GetLineSpan().StartLinePosition.Line - 1;
    }
}
