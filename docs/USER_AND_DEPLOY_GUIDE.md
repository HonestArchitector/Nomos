# Nomos — Руководство пользователя и план развертывания

Этот документ описывает, как начать работу с **Nomos** за 3 минуты на машине разработчика и как поэтапно развернуть экосистему (**VS Code → CLI / `@nomos/sdk` → CI/CD → Nomos Atlas → Air-Gapped**) в команде и компании.

> **100% локально:** Nomos не отправляет исходный код в облако и не собирает телеметрию. Все анализаторы работают локально или внутри вашего CI-контура.

---

## 1. Быстрый старт в IDE (VS Code, Cursor, Windsurf) — 3 минуты

### Шаг 1. Установка
1. Установите основное расширение **Nomos** (`honestarchitector.nomos`) из **VS Code Marketplace** или **Open VSX**.
2. Откройте проект (в доверенной рабочей области) и откройте боковую панель **Nomos (Инспектор)**.
3. Инспектор автоматически определит языки проекта и предложит в один клик установить нужные языковые пакеты:
   - `nomos-csharp` (C#)
   - `nomos-go` (Go)
   - `nomos-typescript` (TypeScript + JavaScript)
   - `nomos-python` (Python 3.10+)
   - `nomos-java` (Java 17+)
   - `nomos-kotlin` (Kotlin, Java 17+)
   - `nomos-ruby` (Ruby 3.3+)

### Шаг 2. Первый анализ и навигация
1. Нажмите **«Анализ рабочей области»** в Инспекторе (или `Ctrl+Shift+P` → `Nomos: Анализ рабочей области`).
2. Откройте **Вид архитектуры** (`Nomos: Показать граф зависимостей`) — он откроется по умолчанию:
   - Переключайте стиль архитектуры в выпадающем списке (`Auto`, `Layered`, `Onion`, `Hexagonal`, `MVC`, `Microkernel`, `Pipeline`).
   - Кликайте по модулю, чтобы провалиться в цветные зоны **Архитектуры типов**; возврат наверх — кнопка `← Модули`.
   - На больших проектах переключите вид на **Матрицу DSM** через меню `Отображение ▾`.
   - Из любого открытого файла нажмите `Nomos: Показать в графе` (`nomos.revealInGraph`), чтобы сразу подсветить этот модуль.
3. Если нужно убрать лишние папки (сгенерированный код, вендорные ассеты) или вернуть исключённые — используйте `Nomos: Управление исключениями` (`nomos.manageExcludes`). По умолчанию `.gitignore`, `.gitmodules`, `node_modules`, `vendor`, `packages`, `bin`, `obj` уже исключены.
4. Для быстрого знакомства с интерфейсом запустите `Nomos: Показать обучение (Quick Tour)` (`nomos.showTutorial`).

### Шаг 3. Подключение встроенного MCP-сервера к ИИ-агентам
- **Внутри VS Code:** после первого анализа сервер `nomos.mcp` регистрируется автоматически. Включите инструменты `nomos_*` в VS Code Chat (Agent mode) или используйте `@nomos-review`, `@nomos-perf`, `@nomos-arch`.
- **Во внешних ИИ-клиентах (Claude Code, Cursor, Windsurf, Claude Desktop):**
  Добавьте в конфиг MCP путь к встроенному бандлу `out/mcp/server.js` (из папки расширения) и папке `.nomos`:
  ```json
  {
    "mcpServers": {
      "nomos": {
        "command": "node",
        "args": [
          "/path/to/honestarchitector.nomos-<version>/out/mcp/server.js",
          "--snapshot", ".nomos",
          "--root", ".",
          "--locale", "ru"
        ]
      }
    }
  }
  ```

---

## 2. Работа с платформонезависимым SDK и CLI (`@nomos/sdk` / `nomos`)

Пакет `sdk/` работает **без IDE** и **без Score** — он экспортирует строго объективные архитектурные факты по контракту `nomos-facts.schema.json` (`1.0.0`) и публикует их в **Nomos Atlas**.

### Локальный экспорт и проверка `facts.json`
```bash
# С использованием локальных анализаторов или автозагрузки паков
npx @nomos/sdk export --root . --out facts.json --download-packs

# Проверка по JSON Schema (1.0.0)
npx @nomos/sdk validate facts.json
```

### Конфигурация `nomos.atlas.json`

#### Одиночный сервис
```json
{
  "atlasUrl": "https://atlas.internal",
  "workspace": "production",
  "serviceId": "svc:orders",
  "includeTypes": true,
  "layerRules": {
    "internal/grpc*": "api",
    "pkg/postgres*": "infrastructure"
  },
  "resourceBindings": [
    {
      "resourceName": "orders.created",
      "moduleId": "internal/kafka",
      "filePath": "internal/kafka/producer.go:42",
      "symbol": "PublishOrderCreated",
      "operation": "publish"
    }
  ]
}
```

#### Монорепозиторий (несколько сервисов за один запуск)
```json
{
  "atlasUrl": "https://atlas.internal",
  "workspace": "production",
  "services": [
    { "id": "svc:orders", "root": "services/orders", "language": "go" },
    { "id": "svc:billing", "root": "services/billing", "language": "csharp" },
    { "id": "svc:gateway", "root": "services/gateway", "language": "typescript" }
  ]
}
```

### Публикация в Nomos Atlas и фиксация релиза
```bash
npx @nomos/sdk publish \
  --atlas-url https://atlas.internal \
  --version v1.4.2 \
  --workspace production \
  --token "$NOMOS_ATLAS_TOKEN" \
  --download-packs \
  --snapshot-release
```
В консоли и JSON-выводе (`--json`) появятся готовые deep-link URL для вставки в PR-отчёт:
- `https://atlas.internal/?workspace=production&service=svc%3Aorders&view=architecture`
- `https://atlas.internal/?workspace=production&focus=svc%3Aorders`

---

## 3. Поэтапный план развертывания в команде и компании

Чтобы внедрение прошло без сопротивления команды и лишних рисков, разворачивайте Nomos в 4 коротких шага:

### Этап 0. Личный пилот (1 день, 1–2 разработчика)
- **Цель:** проверить скорость анализа и точность графа на 1 реальном сервисе.
- **Действия:**
  1. Установить расширение VS Code и нужный языковой пакет.
  2. Прогнать анализ, при необходимости настроить исключения (`nomos.exclude`).
  3. Проверить Вид архитектуры и подключить встроенный MCP-сервер к вашему ИИ-ассистенту.
- **Критерий успеха:** граф читаемый, сторонние библиотеки не шумят, время анализа комфортное.

### Этап 1. Подключение в CI/CD (1 неделя, 1 репозиторий)
- **Цель:** автоматическая архитектурная дельта в Pull Request без блокировки сборок.
- **Вариант A — GitHub Actions (`nomos-ci`, PR-комментарий с дельтой):**
  ```yaml
  name: Nomos Architecture Check
  on: [pull_request]
  jobs:
    nomos:
      runs-on: ubuntu-latest
      permissions:
        pull-requests: write
        contents: read
      steps:
        - uses: actions/checkout@v4
        - uses: HonestArchitector/Nomos@v0.4.1
          with:
            locale: ru
  ```
- **Вариант B — Любой CI (GitLab CI, Jenkins, Azure DevOps) через Docker (`sdk/Dockerfile`):**
  ```yaml
  nomos-export:
    image: ghcr.io/honestarchitector/nomos-sdk:latest
    script:
      - nomos export --root . --out facts.json --download-packs
      - nomos validate facts.json
    artifacts:
      paths: [facts.json]
  ```

### Этап 2. Интеграция с Nomos Atlas (1–2 недели, вся платформа)
- **Цель:** сквозная карта всех микросервисов + drill-down в код каждого сервиса + отслеживание дрейфа между релизами.
- **Действия:**
  1. Поднять `Nomos Atlas` (Docker Compose или Helm/Kubernetes, см. `Nomos-Atlas/docs/USER_AND_DEPLOY_GUIDE.md`).
  2. Добавить `nomos.atlas.json` в репозитории сервисов (указать `serviceId`, при желании `layerRules` и явные `resourceBindings`).
  3. В CD-пайплайне при деплое/теге запускать:
     ```bash
     nomos publish --version "$CI_COMMIT_TAG" --snapshot-release
     ```
  4. Передать секреты `NOMOS_ATLAS_URL`, `NOMOS_ATLAS_TOKEN` (роль `editor`) и `NOMOS_ATLAS_WORKSPACE` через переменные окружения CI.

### Этап 3. Закрытый контур / Air-Gapped (Enterprise)
- **Цель:** работа полностью без доступа к интернету и GitHub Releases.
- **Действия:**
  1. Скачать нужные языковые пакеты (`.vsix`) один раз и положить во внутреннее хранилище / volume CI-раннера (например, `/opt/nomos/packs`).
  2. Собрать образ из `sdk/Dockerfile` и загрузить во внутренний Docker Registry.
  3. Запускать CLI с флагом `--analyzers-dir /opt/nomos/packs` (без `--download-packs`).
  4. В VS Code устанавливать ядро и языковые `.vsix` через `Extensions: Install from VSIX...` или внутренний Open VSX.

---

## 4. Диагностика частых проблем (Troubleshooting)

| Проблема | Причина | Решение |
|---|---|---|
| **Windows PowerShell: `выполнение сценариев отключено` при запуске `npm`/`npx`** | Политика `ExecutionPolicy` блокирует `.ps1`-обёртки | Используйте `npm.cmd` / `npx.cmd` вместо `npm` / `npx` либо запускайте через `node`. |
| **`Python 3.10 or newer не найден`** | Python не в `PATH` или версия ниже 3.10 | Установите Python 3.10+ и убедитесь, что `python3`/`python` доступен в `PATH` (или выберите интерпретатор в `ms-python.python`). |
| **`nomos-typescript` завершился с кодом `134` (OOM)** | Крупный JS/TS проект или попавшие в анализ минифицированные бандлы | Добавьте папки ассетов в `nomos.exclude` / `.gitignore` и при необходимости задайте `NODE_OPTIONS=--max-old-space-size=4096`. |
| **`analyzer pack not found locally` в `nomos export`** | Не указан путь к локальным анализаторам и не включено скачивание | Передайте `--analyzers-dir <папка>` (где лежит `analyzers.json` или `.vsix`) либо флаг `--download-packs`. |
| **HTTP `401` / `403` при `nomos publish`** | Не задан токен или у токена роль `viewer` вместо `editor` | Проверьте `NOMOS_ATLAS_TOKEN` / `--token` и права токена в Nomos Atlas. |
