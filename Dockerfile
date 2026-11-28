# ============================================================
#  AlgoLab — платформа для практики алгоритмов на C#
#  Фронтенд уже собран и закоммичен в src/AlgoLab.Web/wwwroot,
#  поэтому в образе используется готовый билд — сборка быстрая
#  (не требует Node/pnpm/vite и не «висит» на Monaco на слабых VM).
# ============================================================

# --- Сборка backend (.NET 10) ---
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
# Восстанавливаем только веб-проект (тесты в образ не входят).
RUN dotnet restore src/AlgoLab.Web/AlgoLab.Web.csproj
RUN dotnet publish src/AlgoLab.Web/AlgoLab.Web.csproj -c Release -o /app/publish --no-restore /p:UseAppHost=false

# --- Рантайм ---
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
RUN mkdir -p /data && chown -R app:app /data /app || true
COPY --from=build /app/publish .
USER app
ENV ASPNETCORE_URLS=http://+:8080 \
    ConnectionStrings__Default="Data Source=/data/algolab.db"
VOLUME ["/data"]
EXPOSE 8080
ENTRYPOINT ["dotnet", "AlgoLab.Web.dll"]
