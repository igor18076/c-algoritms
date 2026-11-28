using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AlgoLab.Data.Migrations
{
    /// <inheritdoc />
    public partial class Stage2Teacher : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "NeedsOralDefense",
                table: "Submissions",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "IsMandatory",
                table: "SessionProblems",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            // До появления признака обязательности все задачи занятия считались обязательными.
            migrationBuilder.Sql("UPDATE \"SessionProblems\" SET \"IsMandatory\" = 1;");

            migrationBuilder.AddColumn<bool>(
                name: "Archived",
                table: "Problems",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "NeedsOralDefense",
                table: "Submissions");

            migrationBuilder.DropColumn(
                name: "IsMandatory",
                table: "SessionProblems");

            migrationBuilder.DropColumn(
                name: "Archived",
                table: "Problems");
        }
    }
}
