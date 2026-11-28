using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace AlgoLab.Compiler;

/// <summary>
/// Проверяет, что пользовательский код находится внутри поддерживаемого подмножества C#.
/// Неподдерживаемые конструкции отклоняются с понятным диагностическим сообщением (раздел 7 ТЗ).
/// </summary>
public static class SubsetValidator
{
    /// <summary>Возвращает список сообщений о неподдерживаемых конструкциях (пусто = ок).</summary>
    public static List<string> Validate(SyntaxNode root)
    {
        var walker = new UnsupportedWalker();
        walker.Visit(root);
        return walker.Messages;
    }

    private sealed class UnsupportedWalker : CSharpSyntaxWalker
    {
        public readonly List<string> Messages = new();

        public override void VisitForEachStatement(ForEachStatementSyntax node)
        {
            Messages.Add(Format("Конструкция foreach не поддерживается — используйте цикл for или while.", node));
            base.VisitForEachStatement(node);
        }

        public override void VisitQueryExpression(QueryExpressionSyntax node)
        {
            Messages.Add(Format("LINQ-выражения не поддерживаются — реализуйте алгоритм вручную.", node));
            base.VisitQueryExpression(node);
        }

        public override void VisitSimpleLambdaExpression(SimpleLambdaExpressionSyntax node)
        {
            Messages.Add(Format("Лямбда-выражения не поддерживаются.", node));
            base.VisitSimpleLambdaExpression(node);
        }

        public override void VisitParenthesizedLambdaExpression(ParenthesizedLambdaExpressionSyntax node)
        {
            Messages.Add(Format("Лямбда-выражения не поддерживаются.", node));
            base.VisitParenthesizedLambdaExpression(node);
        }

        public override void VisitAnonymousMethodExpression(AnonymousMethodExpressionSyntax node)
        {
            Messages.Add(Format("Анонимные методы не поддерживаются.", node));
            base.VisitAnonymousMethodExpression(node);
        }

        public override void VisitPostfixUnaryExpression(PostfixUnaryExpressionSyntax node)
        {
            if ((node.IsKind(SyntaxKind.PostIncrementExpression) || node.IsKind(SyntaxKind.PostDecrementExpression))
                && node.Operand is ElementAccessExpressionSyntax)
            {
                Messages.Add(Format("Инкремент/декремент элемента массива (например a[i]++) не поддерживается — используйте a[i] = a[i] + 1.", node));
            }
            base.VisitPostfixUnaryExpression(node);
        }

        public override void VisitPrefixUnaryExpression(PrefixUnaryExpressionSyntax node)
        {
            if ((node.IsKind(SyntaxKind.PreIncrementExpression) || node.IsKind(SyntaxKind.PreDecrementExpression))
                && node.Operand is ElementAccessExpressionSyntax)
            {
                Messages.Add(Format("Инкремент/декремент элемента массива (например ++a[i]) не поддерживается — используйте a[i] = a[i] + 1.", node));
            }
            base.VisitPrefixUnaryExpression(node);
        }

        public override void VisitTryStatement(TryStatementSyntax node)
        {
            Messages.Add(Format("Конструкции try/catch в пользовательском коде не поддерживаются.", node));
            base.VisitTryStatement(node);
        }

        public override void VisitThrowStatement(ThrowStatementSyntax node)
        {
            Messages.Add(Format("Явный выброс исключений не поддерживается.", node));
            base.VisitThrowStatement(node);
        }

        public override void VisitSwitchStatement(SwitchStatementSyntax node)
        {
            Messages.Add(Format("Конструкция switch не поддерживается — используйте if/else.", node));
            base.VisitSwitchStatement(node);
        }

        public override void VisitGotoStatement(GotoStatementSyntax node)
        {
            Messages.Add(Format("Оператор goto не поддерживается.", node));
            base.VisitGotoStatement(node);
        }

        public override void VisitYieldStatement(YieldStatementSyntax node)
        {
            Messages.Add(Format("Итераторы (yield) не поддерживаются.", node));
            base.VisitYieldStatement(node);
        }

        public override void VisitUnsafeStatement(UnsafeStatementSyntax node)
        {
            Messages.Add(Format("Небезопасный код (unsafe) не поддерживается.", node));
            base.VisitUnsafeStatement(node);
        }

        public override void VisitFixedStatement(FixedStatementSyntax node)
        {
            Messages.Add(Format("Оператор fixed не поддерживается.", node));
            base.VisitFixedStatement(node);
        }

        public override void VisitCheckedStatement(CheckedStatementSyntax node)
        {
            Messages.Add(Format("Блок checked не поддерживается.", node));
            base.VisitCheckedStatement(node);
        }

        public override void VisitArrayType(ArrayTypeSyntax node)
        {
            if (node.RankSpecifiers.Count > 1 ||
                (node.RankSpecifiers.Count == 1 && node.RankSpecifiers[0].Sizes.Count > 1))
            {
                Messages.Add(Format("Поддерживаются только одномерные массивы (int[]).", node));
            }
            base.VisitArrayType(node);
        }

        public override void VisitPointerType(PointerTypeSyntax node)
        {
            Messages.Add(Format("Указатели не поддерживаются.", node));
            base.VisitPointerType(node);
        }

        public override void VisitRefType(RefTypeSyntax node)
        {
            Messages.Add(Format("Типы ref не поддерживаются.", node));
            base.VisitRefType(node);
        }

        public override void VisitParameter(ParameterSyntax node)
        {
            foreach (var mod in node.Modifiers)
            {
                if (mod.IsKind(SyntaxKind.RefKeyword) || mod.IsKind(SyntaxKind.OutKeyword) || mod.IsKind(SyntaxKind.InKeyword))
                {
                    Messages.Add(Format("Модификаторы ref/out/in параметров не поддерживаются.", node));
                }
            }
            base.VisitParameter(node);
        }

        public override void VisitIdentifierName(IdentifierNameSyntax node)
        {
            if (node.Identifier.Text == "var")
            {
                Messages.Add(Format("Используйте явный тип вместо var.", node));
            }
            base.VisitIdentifierName(node);
        }

        public override void VisitClassDeclaration(ClassDeclarationSyntax node)
        {
            // Вложенные классы/структуры не поддерживаются (код должен состоять только из методов).
            Messages.Add(Format("Объявления классов/структур не поддерживаются — пишите только методы.", node));
            base.VisitClassDeclaration(node);
        }

        public override void VisitStructDeclaration(StructDeclarationSyntax node)
        {
            Messages.Add(Format("Объявления классов/структур не поддерживаются — пишите только методы.", node));
            base.VisitStructDeclaration(node);
        }

        public override void VisitInterfaceDeclaration(InterfaceDeclarationSyntax node)
        {
            Messages.Add(Format("Объявления интерфейсов не поддерживаются.", node));
            base.VisitInterfaceDeclaration(node);
        }

        public override void VisitEnumDeclaration(EnumDeclarationSyntax node)
        {
            Messages.Add(Format("Объявления перечислений не поддерживаются.", node));
            base.VisitEnumDeclaration(node);
        }

        public override void VisitDelegateDeclaration(DelegateDeclarationSyntax node)
        {
            Messages.Add(Format("Объявления делегатов не поддерживаются.", node));
            base.VisitDelegateDeclaration(node);
        }

        public override void VisitObjectCreationExpression(ObjectCreationExpressionSyntax node)
        {
            // new int[n] — допустимо; new List<int>() и прочие коллекции — нет.
            if (node.Type is ArrayTypeSyntax) { base.VisitObjectCreationExpression(node); return; }
            var typeText = node.Type.ToString();
            Messages.Add(Format($"Создание объектов типа «{typeText}» не поддерживается — используйте массивы int[].", node));
            base.VisitObjectCreationExpression(node);
        }

        public override void VisitGenericName(GenericNameSyntax node)
        {
            var text = node.Identifier.Text;
            if (text is "List" or "Dictionary" or "HashSet" or "Stack" or "Queue" or "SortedSet" or "LinkedList" or "Enumerable" or "Array")
            {
                Messages.Add(Format($"Использование «{text}&lt;&gt;» не поддерживается — реализуйте алгоритм на массивах.", node));
            }
            base.VisitGenericName(node);
        }

        private static string Format(string message, SyntaxNode node)
        {
            var line = node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
            return $"Строка {line}: {message}";
        }
    }
}
