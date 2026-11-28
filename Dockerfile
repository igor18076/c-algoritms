# ============================================================
#  AlgoLab — платформа для практики алгоритмов на C#
# ============================================================

# --- 1. Сборка фронтенда (Node + pnpm) ---
FROM node:24-alpine AS frontend
RUN npm install -g pnpm@9
WORKDIR /fe
COPY frontend/package.json frontend/pnpm-lock.yaml* ./
RUN pnpm install --no-frozen-lockfile
COPY frontend/ ./
RUN pnpm build

# --- 2. Сборка backend (.NET 10) ---
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
COPY --from=frontend /src/AlgoLab.Web/wwwroot ./src/AlgoLab.Web/wwwroot
# Восстанавливаем только веб-проект (тесты в образ не входят).
RUN dotnet restore src/AlgoLab.Web/AlgoLab.Web.csproj
RUN dotnet publish src/AlgoLab.Web/AlgoLab.Web.csproj -c Release -o /app/publish --no-restore /p:UseAppHost=false

# --- 3. Рантайм ---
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
