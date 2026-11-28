using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using static Microsoft.CodeAnalysis.CSharp.SyntaxFactory;

namespace AlgoLab.Compiler;

/// <summary>
/// Инструментатор пользовательского кода на базе Roslyn (CSharpSyntaxRewriter).
/// Внедряет вызовы <see cref="AlgoLab.Core.Tracing.Tracer"/> в поддерживаемые конструкции,
/// сохраняя семантику исходной программы. Не выполняет повторного вычисления выражений
/// с побочными эффектами: подвыражения вычисляются один раз и передаются аргументом.
/// </summary>
public sealed class Instrumenter : CSharpSyntaxRewriter
{
    private static readonly ExpressionSyntax Tracer =
        ParseExpression("AlgoLab.Core.Tracing.Tracer");

    private readonly SemanticModel _semantics;
    private readonly InstrumentationLevel _level;
    private readonly bool _recordLines;
    private readonly int _lineOffset;
    private string? _currentMethod;
    private Dictionary<string, int>? _usedNames;
    private HashSet<string>? _generatedNames;

    private bool Full => _level == InstrumentationLevel.Full;
    private bool InstrumentData => _level != InstrumentationLevel.None;

    public Instrumenter(SemanticModel semantics, InstrumentationLevel level, bool recordLines, int lineOffset)
    {
        _semantics = semantics;
        _level = level;
        _recordLines = recordLines;
        _lineOffset = lineOffset;
    }

    public static SyntaxNode Instrument(SyntaxNode root, SemanticModel semantics, InstrumentationLevel level, bool recordLines, int lineOffset)
    {
        return new Instrumenter(semantics, level, recordLines, lineOffset).Visit(root);
    }

    // ---------- Методы ----------

    public override SyntaxNode? VisitMethodDeclaration(MethodDeclarationSyntax node)
    {
        if (!InstrumentData)
            return base.VisitMethodDeclaration(node);

        _currentMethod = node.Identifier.Text;
        _generatedNames = new HashSet<string>();
        _usedNames = node.DescendantTokens()
            .Where(t => t.IsKind(SyntaxKind.IdentifierToken))
            .GroupBy(t => t.Text)
            .ToDictionary(g => g.Key, g => g.Count());

        var returnTypeIsVoid = node.ReturnType is PredefinedTypeSyntax pts
            && pts.Keyword.IsKind(SyntaxKind.VoidKeyword);

        var body = node.Body;
        if (body is null)
            return base.VisitMethodDeclaration(node); // expression-bodied — не в подмножестве

        // Тело с инструментированием (для Full добавляем пролог/эпилог и try/catch).
        var bodyStatements = new List<StatementSyntax>();
        VisitStatementList(body.Statements, bodyStatements);

        if (returnTypeIsVoid && Full && body.Statements.LastOrDefault() is not ReturnStatementSyntax)
        {
            bodyStatements.Add(Stmt(Call("ExitMethod", new ExpressionSyntax[]
            {
                Str(node.Identifier.Text),
                LiteralExpression(SyntaxKind.NullLiteralExpression),
            }, Line(node))));
        }

        if (!Full)
        {
            // CountersOnly: журнал событий не пишется, но глубина рекурсии и кооперативная
            // отмена должны работать — добавляем только EnterMethod/ExitMethod.
            bodyStatements.Insert(0, Stmt(Call("EnterMethod", new ExpressionSyntax[]
            {
                Str(node.Identifier.Text),
            }, Line(node))));

            if (returnTypeIsVoid && body.Statements.LastOrDefault() is not ReturnStatementSyntax)
            {
                bodyStatements.Add(Stmt(Call("ExitMethod", new ExpressionSyntax[]
                {
                    Str(node.Identifier.Text),
                    LiteralExpression(SyntaxKind.NullLiteralExpression),
                }, Line(node))));
            }
            return node.WithBody(Block(bodyStatements));
        }

        // try { body } catch (Exception __algolab_ex) { RecordException; throw; }
        var catchDecl = CatchDeclaration(ParseTypeName("Exception"), Identifier("__algolab_ex"));
        var catchClause = CatchClause(catchDecl, null, Block(
            Stmt(Call("RecordException", new ExpressionSyntax[] { IdentifierName("__algolab_ex") }, Line(node))),
            ThrowStatement()));
        var tryStatement = TryStatement(Block(bodyStatements), SingletonList(catchClause), null);

        var final = new List<StatementSyntax>();
        final.Add(Stmt(Call("EnterMethod", new ExpressionSyntax[] { Str(node.Identifier.Text) }, Line(node))));
        foreach (var p in node.ParameterList.Parameters)
        {
            var pname = p.Identifier.Text;
            if (IsIntArray(p.Type))
                final.Add(Stmt(Call("Snapshot", new ExpressionSyntax[] { Str(pname), IdentifierName(pname) }, Line(p))));
            else
                final.Add(Stmt(Call("VariableSet", new ExpressionSyntax[] { Str(pname), Str(TypeNameOfType(p.Type)), IdentifierName(pname) }, Line(p))));
        }
        final.Add(tryStatement);

        return node.WithBody(Block(final));
    }

    // ---------- Блоки и инструкции ----------

    public override SyntaxNode? VisitBlock(BlockSyntax node)
    {
        var result = new List<StatementSyntax>();
        VisitStatementList(node.Statements, result);
        return node.WithStatements(List(result));
    }

    /// <summary>
    /// Посещает список инструкций с распознаванием обмена через временную переменную.
    /// Используется как для блоков, так и для тела метода (чтобы swap распознавался и на верхнем уровне).
    /// </summary>
    private void VisitStatementList(SyntaxList<StatementSyntax> statements, List<StatementSyntax> target)
    {
        for (int i = 0; i < statements.Count; i++)
        {
            if (Full && TryMatchSwap(statements, i, out var swapCall, out var consumed))
            {
                target.Add(Stmt(swapCall));
                i += consumed - 1;
                continue;
            }
            AddStatement(target, Visit(statements[i]));
        }
    }

    public override SyntaxNode? VisitExpressionStatement(ExpressionStatementSyntax node)
    {
        if (!InstrumentData)
            return base.VisitExpressionStatement(node);

        // x = expr;  →  x = <expr>;  Tracer.VariableSet("x", "int", x, L);
        if (Full && node.Expression is AssignmentExpressionSyntax a
            && a.IsKind(SyntaxKind.SimpleAssignmentExpression)
            && a.Left is IdentifierNameSyntax id)
        {
            var newAssign = (ExpressionSyntax)Visit(a)!;
            var name = id.Identifier.Text;
            var type = TypeNameOf(id);
            return Block(
                ExpressionStatement(newAssign),
                Stmt(Call("VariableSet", new ExpressionSyntax[] { Str(name), Str(type), IdentifierName(name) }, Line(node))));
        }

        return base.VisitExpressionStatement(node);
    }

    public override SyntaxNode? VisitLocalDeclarationStatement(LocalDeclarationStatementSyntax node)
    {
        if (!InstrumentData)
            return base.VisitLocalDeclarationStatement(node);

        if (node.Modifiers.Any(m => m.IsKind(SyntaxKind.ConstKeyword)))
            return base.VisitLocalDeclarationStatement(node);

        var type = node.Declaration.Type;
        var isArray = IsIntArray(type);
        var results = new List<StatementSyntax>();
        foreach (var v in node.Declaration.Variables)
        {
            if (v.Initializer is null)
            {
                results.Add(node.WithDeclaration(VariableDeclaration(type).AddVariables(v.WithoutTrivia())));
                continue;
            }
            var init = (ExpressionSyntax)Visit(v.Initializer.Value)!;
            var name = v.Identifier.Text;
            var decl = node.WithDeclaration(
                VariableDeclaration(type).AddVariables(
                    VariableDeclarator(v.Identifier).WithInitializer(EqualsValueClause(init))));
            results.Add(decl);
            if (Full)
            {
                if (isArray)
                    results.Add(Stmt(Call("Snapshot", new ExpressionSyntax[] { Str(name), IdentifierName(name) }, Line(v))));
                else
                    results.Add(Stmt(Call("VariableSet", new ExpressionSyntax[] { Str(name), Str(TypeNameOfType(type)), IdentifierName(name) }, Line(v))));
            }
        }
        if (results.Count == 1) return results[0];
        return Block(results);
    }

    public override SyntaxNode? VisitReturnStatement(ReturnStatementSyntax node)
    {
        if (!InstrumentData)
            return base.VisitReturnStatement(node);

        if (node.Expression is null)
        {
            // void-return: закрываем кадр метода (во всех режимах инструментирования).
            if (_currentMethod is not null)
                return Block(
                    Stmt(Call("ExitMethod", new ExpressionSyntax[]
                    {
                        Str(_currentMethod),
                        LiteralExpression(SyntaxKind.NullLiteralExpression),
                    }, Line(node))),
                    ReturnStatement());
            return node;
        }

        var value = (ExpressionSyntax)Visit(node.Expression)!;
        if (!Full)
        {
            // CountersOnly: без события Return, но с выходом из метода для корректного учёта глубины.
            if (_currentMethod is null)
                return node.WithExpression(value);

            var retTmp = IdentifierName(FreshName("__algolab_ret"));
            return Block(
                LocalDeclarationStatement(VariableDeclaration(ParseTypeName("var"))
                    .AddVariables(VariableDeclarator(retTmp.Identifier).WithInitializer(EqualsValueClause(value)))),
                Stmt(Call("ExitMethod", new ExpressionSyntax[] { Str(_currentMethod), retTmp }, Line(node))),
                ReturnStatement(retTmp));
        }

        var tmp = IdentifierName(FreshName("__algolab_ret"));
        return Block(
            LocalDeclarationStatement(VariableDeclaration(ParseTypeName("var"))
                .AddVariables(VariableDeclarator(tmp.Identifier).WithInitializer(EqualsValueClause(value)))),
            Stmt(Call("Return", new ExpressionSyntax[] { tmp }, Line(node))),
            Stmt(Call("ExitMethod", new ExpressionSyntax[] { Str(_currentMethod ?? "?"), tmp }, Line(node))),
            ReturnStatement(tmp));
    }

    // ---------- Условия и циклы ----------

    public override SyntaxNode? VisitIfStatement(IfStatementSyntax node)
    {
        var cond = (ExpressionSyntax)Visit(node.Condition)!;
        var then = (StatementSyntax)Visit(node.Statement)!;
        var els = node.Else is null ? null : (ElseClauseSyntax)Visit(node.Else);

        if (Full)
        {
            cond = Call("Branch", new ExpressionSyntax[] { Str(node.Condition.ToString()), cond }, Line(node));
        }

        return node.WithCondition(cond).WithStatement(then).WithElse(els);
    }

    public override SyntaxNode? VisitWhileStatement(WhileStatementSyntax node)
    {
        var cond = (ExpressionSyntax)Visit(node.Condition)!;
        var body = (StatementSyntax)Visit(node.Statement)!;
        return node.WithCondition(cond).WithStatement(WithPrologue(body, node));
    }

    public override SyntaxNode? VisitDoStatement(DoStatementSyntax node)
    {
        var body = (StatementSyntax)Visit(node.Statement)!;
        var cond = (ExpressionSyntax)Visit(node.Condition)!;
        return node.WithStatement(WithPrologue(body, node)).WithCondition(cond);
    }

    public override SyntaxNode? VisitForStatement(ForStatementSyntax node)
    {
        var cond = node.Condition is null ? null : (ExpressionSyntax)Visit(node.Condition)!;
        var incr = node.Incrementors.Count > 0
            ? SeparatedList(node.Incrementors.Select(e => (ExpressionSyntax)Visit(e)!))
            : default;
        var body = (StatementSyntax)Visit(node.Statement)!;

        var loopVar = TryGetLoopVariable(node);
        var prologue = LoopPrologue(node, loopVar);
        var newBody = Prepend(prologue, body);

        var updated = node.WithCondition(cond).WithIncrementors(incr).WithStatement(newBody);
        if (node.Declaration is not null)
        {
            var decl = (VariableDeclarationSyntax)Visit(node.Declaration);
            updated = updated.WithDeclaration(decl);
        }
        else if (node.Initializers.Count > 0)
        {
            var init = SeparatedList(node.Initializers.Select(e => (ExpressionSyntax)Visit(e)!));
            updated = updated.WithInitializers(init);
        }
        return updated;
    }

    // ---------- Выражения ----------

    public override SyntaxNode? VisitAssignmentExpression(AssignmentExpressionSyntax node)
    {
        if (!InstrumentData)
            return base.VisitAssignmentExpression(node);

        if (node.Left is ElementAccessExpressionSyntax eae)
        {
            if (!node.IsKind(SyntaxKind.SimpleAssignmentExpression))
                return base.VisitAssignmentExpression(node); // сложные присваивания отклоняются валидатором

            var arr = (ExpressionSyntax)Visit(eae.Expression)!;
            var idx = (ExpressionSyntax)Visit(eae.ArgumentList.Arguments[0].Expression)!;
            var rhs = (ExpressionSyntax)Visit(node.Right)!;
            return Call("WriteElement", new ExpressionSyntax[] { Str(ArrayName(eae.Expression)), arr, idx, rhs }, Line(node));
        }

        var newRight = (ExpressionSyntax)Visit(node.Right)!;
        return node.WithRight(newRight);
    }

    public override SyntaxNode? VisitElementAccessExpression(ElementAccessExpressionSyntax node)
    {
        if (!InstrumentData)
            return base.VisitElementAccessExpression(node);

        if (IsWriteTarget(node))
            return node; // обрабатывается родительским присваиванием/оператором

        var arr = (ExpressionSyntax)Visit(node.Expression)!;
        var idx = (ExpressionSyntax)Visit(node.ArgumentList.Arguments[0].Expression)!;
        return Call("ReadElement", new ExpressionSyntax[] { Str(ArrayName(node.Expression)), arr, idx }, Line(node));
    }

    public override SyntaxNode? VisitBinaryExpression(BinaryExpressionSyntax node)
    {
        var isComparison = node.Kind() is
            SyntaxKind.LessThanExpression or SyntaxKind.GreaterThanExpression or
            SyntaxKind.LessThanOrEqualExpression or SyntaxKind.GreaterThanOrEqualExpression or
            SyntaxKind.EqualsExpression or SyntaxKind.NotEqualsExpression;

        if (isComparison && InstrumentData && IsIntBinary(node))
        {
            var left = (ExpressionSyntax)Visit(node.Left)!;
            var right = (ExpressionSyntax)Visit(node.Right)!;
            var op = node.OperatorToken.Text;
            return Call("CmpInt", new ExpressionSyntax[] { left, right, Str(op) }, Line(node));
        }

        return base.VisitBinaryExpression(node);
    }

    // ---------- Вспомогательные ----------

    private int Line(SyntaxNode n)
    {
        var line = n.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
        return Math.Max(1, line - _lineOffset);
    }

    private static ExpressionSyntax Str(string s) =>
        LiteralExpression(SyntaxKind.StringLiteralExpression, Literal(s));

    private static ExpressionSyntax Call(string method, IEnumerable<ExpressionSyntax> args, int line)
    {
        var list = args.ToList();
        list.Add(LiteralExpression(SyntaxKind.NumericLiteralExpression, Literal(line)));
        return InvocationExpression(
            MemberAccessExpression(SyntaxKind.SimpleMemberAccessExpression, Tracer, IdentifierName(method)),
            ArgumentList(SeparatedList(list.Select(Argument))));
    }

    private static StatementSyntax Stmt(ExpressionSyntax e) => ExpressionStatement(e);

    private static string ArrayName(ExpressionSyntax e) =>
        e is IdentifierNameSyntax id ? id.Identifier.Text : "arr";

    private static string TypeNameOfType(TypeSyntax? t)
    {
        if (t is null) return "object";
        if (t is PredefinedTypeSyntax p) return p.Keyword.ValueText;
        if (t is ArrayTypeSyntax a) return TypeNameOfType(a.ElementType) + "[]";
        return t.ToString();
    }

    private static bool IsIntArray(TypeSyntax? t) =>
        t is ArrayTypeSyntax arr && arr.ElementType is PredefinedTypeSyntax p
        && p.Keyword.IsKind(SyntaxKind.IntKeyword);

    private static bool IsIntType(TypeSyntax? t) =>
        t is PredefinedTypeSyntax p && p.Keyword.IsKind(SyntaxKind.IntKeyword);

    private string TypeNameOf(ExpressionSyntax e)
    {
        var t = _semantics.GetTypeInfo(e).Type;
        return TypeName(t);
    }

    private static string TypeName(ITypeSymbol? t)
    {
        if (t is null) return "object";
        if (t is IArrayTypeSymbol arr) return TypeName(arr.ElementType) + "[]";
        return t.SpecialType switch
        {
            SpecialType.System_Int32 => "int",
            SpecialType.System_Boolean => "bool",
            SpecialType.System_String => "string",
            SpecialType.System_Int64 => "long",
            _ => t.Name,
        };
    }

    private bool IsIntBinary(BinaryExpressionSyntax node)
    {
        var l = _semantics.GetTypeInfo(node.Left).Type;
        var r = _semantics.GetTypeInfo(node.Right).Type;
        return IsIntType(l) && IsIntType(r);
    }

    private static bool IsIntType(ITypeSymbol? t) => t?.SpecialType == SpecialType.System_Int32;

    private static bool IsWriteTarget(ElementAccessExpressionSyntax node)
    {
        var parent = node.Parent;
        if (parent is AssignmentExpressionSyntax a && a.Left == node) return true;
        if (parent is PrefixUnaryExpressionSyntax pu && (pu.IsKind(SyntaxKind.PreIncrementExpression) || pu.IsKind(SyntaxKind.PreDecrementExpression))) return true;
        if (parent is PostfixUnaryExpressionSyntax po && (po.IsKind(SyntaxKind.PostIncrementExpression) || po.IsKind(SyntaxKind.PostDecrementExpression))) return true;
        return false;
    }

    private string FreshName(string baseName)
    {
        var name = baseName;
        int n = 0;
        while ((_usedNames is not null && _usedNames.ContainsKey(name)) ||
               (_generatedNames is not null && _generatedNames.Contains(name)))
        {
            name = baseName + "_" + n++;
        }
        _generatedNames ??= new HashSet<string>();
        _generatedNames.Add(name);
        return name;
    }

    private StatementSyntax WithPrologue(StatementSyntax body, SyntaxNode loopNode)
    {
        if (!Full) return body;
        return Prepend(LoopPrologue(loopNode, null), body);
    }

    private List<StatementSyntax> LoopPrologue(SyntaxNode loopNode, string? loopVar)
    {
        var list = new List<StatementSyntax>();
        list.Add(Stmt(Call("Iteration", new ExpressionSyntax[] { Num(Line(loopNode)) }, Line(loopNode))));
        if (_recordLines)
            list.Add(Stmt(Call("Line", new ExpressionSyntax[] { }, Line(loopNode))));
        if (loopVar is not null)
            list.Add(Stmt(Call("VariableSet", new ExpressionSyntax[] { Str(loopVar), Str("int"), IdentifierName(loopVar) }, Line(loopNode))));
        return list;
    }

    private static ExpressionSyntax Num(int n) =>
        LiteralExpression(SyntaxKind.NumericLiteralExpression, Literal(n));

    private static string? TryGetLoopVariable(ForStatementSyntax node)
    {
        if (node.Declaration is { Variables.Count: 1 } d)
        {
            var v = d.Variables[0];
            if (d.Type is PredefinedTypeSyntax p && p.Keyword.IsKind(SyntaxKind.IntKeyword))
                return v.Identifier.Text;
        }
        return null;
    }

    private static StatementSyntax Prepend(List<StatementSyntax> prologue, StatementSyntax body)
    {
        var list = new List<StatementSyntax>(prologue);
        if (body is BlockSyntax b) list.AddRange(b.Statements);
        else list.Add(body);
        return Block(list);
    }

    private static void AddStatement(List<StatementSyntax> target, SyntaxNode? node)
    {
        if (node is null) return;
        if (node is BlockSyntax b) { target.AddRange(b.Statements); return; }
        if (node is StatementSyntax s) { target.Add(s); return; }
    }

    // ---------- Распознавание перестановки ----------

    private bool TryMatchSwap(SyntaxList<StatementSyntax> statements, int i, out ExpressionSyntax call, out int consumed)
    {
        call = null!;
        consumed = 0;
        if (i + 2 >= statements.Count) return false;

        if (statements[i] is not LocalDeclarationStatementSyntax decl) return false;
        if (decl.Modifiers.Any(m => m.IsKind(SyntaxKind.ConstKeyword))) return false;
        if (!IsIntType(decl.Declaration.Type)) return false;
        if (decl.Declaration.Variables.Count != 1) return false;
        var tempVar = decl.Declaration.Variables[0];
        if (tempVar.Initializer?.Value is not ElementAccessExpressionSyntax e1) return false;
        var temp = tempVar.Identifier.Text;

        if (statements[i + 1] is not ExpressionStatementSyntax es2 || es2.Expression is not AssignmentExpressionSyntax a2) return false;
        if (statements[i + 2] is not ExpressionStatementSyntax es3 || es3.Expression is not AssignmentExpressionSyntax a3) return false;
        if (!a2.IsKind(SyntaxKind.SimpleAssignmentExpression) || !a3.IsKind(SyntaxKind.SimpleAssignmentExpression)) return false;
        if (a2.Left is not ElementAccessExpressionSyntax l2 || a2.Right is not ElementAccessExpressionSyntax r2) return false;
        if (a3.Left is not ElementAccessExpressionSyntax l3 || a3.Right is not IdentifierNameSyntax id3) return false;
        if (id3.Identifier.Text != temp) return false;

        // Проверка согласованности массива и индексов (покрывает канонический и зеркальный вариант).
        var arrText = e1.Expression.ToString();
        if (l2.Expression.ToString() != arrText || r2.Expression.ToString() != arrText || l3.Expression.ToString() != arrText) return false;
        var i1 = e1.ArgumentList.Arguments[0].Expression.ToString();
        var i2 = l2.ArgumentList.Arguments[0].Expression.ToString();
        var j2 = r2.ArgumentList.Arguments[0].Expression.ToString();
        var j3 = l3.ArgumentList.Arguments[0].Expression.ToString();
        if (i1 != i2 || j2 != j3 || i1 == j2) return false;

        // Переменная temp не должна использоваться где-либо ещё (ровно 2 вхождения: объявление и чтение).
        if (_usedNames is not null && _usedNames.GetValueOrDefault(temp) != 2) return false;

        var arr = (ExpressionSyntax)Visit(e1.Expression)!;
        var idxA = (ExpressionSyntax)Visit(e1.ArgumentList.Arguments[0].Expression)!;
        var idxB = (ExpressionSyntax)Visit(r2.ArgumentList.Arguments[0].Expression)!;
        call = Call("SwapElements", new ExpressionSyntax[] { Str(ArrayName(e1.Expression)), arr, idxA, idxB }, Line(decl));
        consumed = 3;
        return true;
    }

}
