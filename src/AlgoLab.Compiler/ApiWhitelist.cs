using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace AlgoLab.Compiler;

/// <summary>
/// Белый список API, доступного пользовательскому коду.
/// В отличие от чёрного списка отдельных методов, здесь разрешён ТОЛЬКО ограниченный набор типов,
/// что закрывает пути обхода (System.IO, System.Diagnostics, System.Net, System.Environment,
/// System.Reflection, System.Runtime.InteropServices и т.п.).
/// </summary>
public static class ApiWhitelist
{
    private static readonly HashSet<string> AllowedTypes = new(StringComparer.Ordinal)
    {
        "System.Object",
        "System.String",
        "System.Boolean",
        "System.Int32",
        "System.Int64",
        "System.Char",
        "System.Double",
        "System.Single",
        "System.Math",
        "System.Array",
        "System.ValueTuple",
        "System.Exception",
    };

    /// <summary>Проверяет все обращения к внешнему API и возвращает список нарушений.</summary>
    public static List<string> Validate(SemanticModel model, SyntaxNode root, int lineOffset)
    {
        var violations = new List<string>();
        var reported = new HashSet<string>();

        foreach (var node in root.DescendantNodes())
        {
            ISymbol? symbol = node switch
            {
                InvocationExpressionSyntax inv => model.GetSymbolInfo(inv).Symbol,
                ObjectCreationExpressionSyntax oc => model.GetSymbolInfo(oc).Symbol ?? model.GetTypeInfo(oc.Type).Type,
                MemberAccessExpressionSyntax ma => model.GetSymbolInfo(ma).Symbol,
                _ => null,
            };
            if (symbol is null) continue;

            var containingType = ContainingType(symbol);
            if (containingType is null) continue;          // лямбды/локальные/параметры
            if (containingType.TypeKind == TypeKind.Array) continue; // работа с массивом (Length, Clone)

            var full = containingType.ToDisplayString();
            if (full.StartsWith("AlgoLab.UserCode", StringComparison.Ordinal)) continue; // методы самого студента
            if (AllowedTypes.Contains(full)) continue;

            var loc = node.GetLocation().GetLineSpan().StartLinePosition;
            var message = $"Строка {Math.Max(1, loc.Line + 1 - lineOffset)}: использование «{full}» не разрешено в решении. " +
                          "Допустимы только базовые типы (int, int[], bool, string), Math и собственные методы.";
            if (reported.Add(message)) violations.Add(message);
        }

        return violations;
    }

    private static ITypeSymbol? ContainingType(ISymbol symbol) => symbol switch
    {
        IMethodSymbol m => m.ContainingType,
        IPropertySymbol p => p.ContainingType,
        IFieldSymbol f => f.ContainingType,
        IEventSymbol e => e.ContainingType,
        INamedTypeSymbol t => t,
        _ => null,
    };
}
