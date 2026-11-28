# Развёртывание AlgoLab на облачном сервере

Подходит любой Linux-сервер с Docker: VPS, облачная VM, выделенный сервер.

## Требования

- Linux (Ubuntu 22.04/24.04 или Debian 12+);
- **≥ 2 ГБ RAM** (сборка + запуск Roslyn + изолированные подпроцессы; 1 ГБ — на грани, добавьте swap);
- 2+ vCPU, 20+ ГБ диска;
- исходящий интернет для `docker compose build` (NuGet/npm) — дальше приложение работает автономно;
- открытый порт: `8080` или `80/443` (если ставите домен и HTTPS через reverse-proxy).

## 1. Установить Docker и git

```bash
# официальный скрипт (ставит docker + compose plugin)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker   # или перелогиньтесь

# проверка
docker --version && docker compose version
sudo apt install -y git
```

## 2. Склонировать репозиторий

**Публичный репозиторий:**
```bash
git clone https://github.com/igor18076/c-algoritms.git
cd c-algoritms
```

**Приватный репозиторий** — один из вариантов:
```bash
# PAT (Personal Access Token со scope repo)
git clone https://<LOGIN>:<TOKEN>@github.com/igor18076/c-algoritms.git

# или SSH deploy key (add deploy key в GitHub → Settings → Deploy keys)
git clone git@github.com:igor18076/c-algoritms.git
```

## 3. Настроить `.env`

```bash
cat > .env <<'EOF'
TEACHER_USERNAME=teacher
TEACHER_PASSWORD=ЗаменитеНаСложныйПароль
TEACHER_NAME=Преподаватель
MAX_PARALLELISM=4
TIMEOUT_MS=5000
MEMORY_LIMIT_BYTES=268435456
EOF
```

> Если `TEACHER_PASSWORD` не задан, при первом старте генерируется случайный и пишется в лог (`docker compose logs algolab`).

## 4. Запустить

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f algolab   # дождитесь Applying migrations + Now listening
```

Сборка быстрая (пара минут): **фронтенд уже собран и закоммичен** в `src/AlgoLab.Web/wwwroot`, Docker использует готовый билд и не запускает `pnpm build`. Далее приложение слушает порт `8080`.

> Если нужно **пересобрать фронтенд** после правок исходников (`frontend/`): на машине с Node.js выполните `cd frontend && pnpm install && pnpm build` (результат пишется в `src/AlgoLab.Web/wwwroot`), затем закоммитьте изменения и пересоберите образ. На слабых VM сборка Monaco через `vite` может занимать десятки минут — поэтому по умолчанию используется готовый билд.

## 5. Открыть порт

```bash
# Ubuntu/Debian + ufw
sudo ufw allow 8080/tcp
```

В панели облачного провайдера (Security Group / Firewall) **обязательно** откройте входящий TCP `8080` (или `80/443`).

## 6. Проверить

```bash
curl -I http://localhost:8080/                 # 200
curl -s http://localhost:8080/api/auth/me      # {"role":null,...}
```

Откройте `http://<PUBLIC_IP>:8080`:
- студент: код группы `DEMO123` + ФИО;
- преподаватель: `teacher` / ваш `TEACHER_PASSWORD` (или сгенерированный из логов).

## 7. Домен и HTTPS (опционально, рекомендуется)

Поставьте Caddy с автоматическим сертификатом:

```bash
sudo apt install -y caddy
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
algolab.example.com {
    reverse_proxy 127.0.0.1:8080
}
EOF
sudo systemctl restart caddy
```

Откройте `80/443`, направьте A-запись домена на IP сервера. После этого рекомендуется **не** публиковать 8080 наружу — измените в `docker-compose.yml`:

```yaml
ports:
  - "127.0.0.1:8080:8080"
```

и пересоберите (`docker compose up -d`).

## 8. Безопасность (важно)

Приложение **исполняет недоверенный C#-код**. Даже с белым списком API, лимитами и изоляцией в отдельном процессе не выставляйте сервер «всему интернету» без ограничений:

- ограничьте доступ на уровне Security Group (IP учебного заведения) или закройте **Cloudflare Tunnel / WireGuard VPN**;
- вход студента — по коду группы; **rate limiting на логин в приложении нет**, поэтому публичный код группы лучше не публиковать (создавайте на занятие отдельную группу и меняйте код);
- держите Docker и ОС обновлёнными; не монтируйте docker.sock в контейнеры.
- доступ к БД и секретам у среды исполнения отсутствует (очистка окружения + белый список API).

## 9. Обновление

```bash
cd c-algoritms
git pull
docker compose up -d --build
```

## 10. Резервное копирование

БД — SQLite на томе `algolab-data` (в контейнере `/data/algolab.db`).

```bash
# бэкап
docker run --rm -v algolab_algolab-data:/data -v "$PWD":/backup alpine \
  cp /data/algolab.db /backup/algolab-$(date +%F).db

# восстановление (контейнер остановлен)
docker compose stop
docker run --rm -v algolab_algolab-data:/data -v "$PWD":/backup alpine \
  cp /backup/algolab-YYYY-MM-DD.db /data/algolab.db
docker compose start
```

## 11. Диагностика

```bash
docker compose ps
docker compose logs --tail=200 algolab
docker stats                    # потребление CPU/RAM
curl -I http://localhost:8080/  # приложение отвечает?
```
