using Microsoft.EntityFrameworkCore;

namespace AlgoLab.Data;

public sealed class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<Group> Groups => Set<Group>();
    public DbSet<User> Users => Set<User>();
    public DbSet<Problem> Problems => Set<Problem>();
    public DbSet<TestCase> Tests => Set<TestCase>();
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<SessionProblem> SessionProblems => Set<SessionProblem>();
    public DbSet<Submission> Submissions => Set<Submission>();
    public DbSet<SavedSolution> SavedSolutions => Set<SavedSolution>();
    public DbSet<PredictAttempt> PredictAttempts => Set<PredictAttempt>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        base.OnModelCreating(b);

        b.Entity<Group>().HasIndex(g => g.JoinCode).IsUnique();

        b.Entity<User>()
            .HasIndex(u => u.Username).IsUnique();
        b.Entity<User>()
            .HasOne(u => u.Group)
            .WithMany(g => g.Users)
            .HasForeignKey(u => u.GroupId)
            .OnDelete(DeleteBehavior.SetNull);

        b.Entity<Problem>().HasIndex(p => p.Slug).IsUnique();

        b.Entity<TestCase>()
            .HasOne(t => t.Problem)
            .WithMany(p => p.Tests)
            .HasForeignKey(t => t.ProblemId)
            .OnDelete(DeleteBehavior.Cascade);

        b.Entity<SessionProblem>()
            .HasOne(sp => sp.Session)
            .WithMany(s => s.Problems)
            .HasForeignKey(sp => sp.SessionId)
            .OnDelete(DeleteBehavior.Cascade);

        b.Entity<Submission>()
            .HasIndex(s => new { s.UserId, s.ProblemId });
        b.Entity<Submission>()
            .HasOne(s => s.Problem)
            .WithMany()
            .HasForeignKey(s => s.ProblemId)
            .OnDelete(DeleteBehavior.Cascade);

        b.Entity<SavedSolution>()
            .HasIndex(s => new { s.UserId, s.ProblemId }).IsUnique();
        b.Entity<SavedSolution>()
            .HasOne(s => s.Problem)
            .WithMany()
            .HasForeignKey(s => s.ProblemId)
            .OnDelete(DeleteBehavior.Cascade);

        // Ответы режима «Предскажи следующий шаг»: связь со студентом и задачей.
        b.Entity<PredictAttempt>()
            .HasIndex(a => new { a.UserId, a.ProblemId });
        b.Entity<PredictAttempt>()
            .HasOne(a => a.User)
            .WithMany()
            .HasForeignKey(a => a.UserId)
            .OnDelete(DeleteBehavior.Cascade);
        b.Entity<PredictAttempt>()
            .HasOne(a => a.Problem)
            .WithMany()
            .HasForeignKey(a => a.ProblemId)
            .OnDelete(DeleteBehavior.Cascade);

        // Перечисления храним как строки для читаемости.
        b.Entity<Problem>().Property(p => p.Level).HasConversion<string>();
        b.Entity<Problem>().Property(p => p.Category).HasConversion<string>();
        b.Entity<User>().Property(u => u.Role).HasConversion<string>();
        b.Entity<Submission>().Property(s => s.Status).HasConversion<string>();
    }
}
