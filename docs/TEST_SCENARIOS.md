# Nomos — Сценарий испытаний и приёмки (QA & Acceptance Test Scenarios)

Этот документ содержит воспроизводимые сценарии приёмочных испытаний для всех компонентов **Nomos**:
- VS Code-расширения (`extension/` + 7 языковых пакетов на 8 языков)
- Встроенного MCP-сервера и чат-участников (`@nomos-review`, `@nomos-perf`, `@nomos-arch`)
- Платформонезависимой библиотеки и CLI (`sdk/` — `@nomos/sdk`, `nomos`)
- Сквозной интеграции `Nomos SDK ↔ Nomos Atlas`
- Headless CI-раннера (`ci/` — `nomos-ci` и `action.yml`)

> **Философия проверки (D-021):** Nomos не выносит вердиктов «хорошо/плохо» и не меняет код возврата от числа находок или балла Score. Ошибкой (exit code ≠ 0) считается только реальный сбой анализатора, невалидный контракт или сетевая/конфигурационная ошибка.

---

## 1. Подготовка стенда испытаний

### Минимальные требования
- Node.js `>= 22.18`
- VS Code `>= 1.96` (для сценариев IDE)
- Для локального прогона нативных анализаторов: Go `1.24+`, .NET SDK `10.0`, Python `3.10+`, JDK `17+`, Ruby `3.3+`
- Для интеграционных тестов с Atlas: запущенный `Nomos Atlas` (`docker compose -f docker-compose.demo.yml up` или `go run ./cmd/atlas -demo -addr :8080`)

### Быстрая автоматическая проверка перед ручным прогоном
```powershell
# 1. Ядро расширения и границы архитектуры
cd extension
npm.cmd test
npm.cmd run check-boundary
npm.cmd run check-l10n

# 2. Платформонезависимый SDK и CLI
cd ..\sdk
npm.cmd run typecheck
npm.cmd run build
npm.cmd test

# 3. CI-раннер
cd ..\ci
npm.cmd run typecheck
npm.cmd test
```

---

## 2. Сценарии испытаний VS Code-расширения (`extension/`)

### TS-01. Первый запуск, онбординг и автоопределение языков
- **Предусловие:** Установлено ядро `honestarchitector.nomos` и хотя бы 1 языковой пакет (например, `nomos-go` или `nomos-typescript`). Открыта доверенная папка с исходным кодом **без** файла `nomos.json`.
- **Шаги:**
  1. Открыть боковую панель **Nomos (Инспектор)**.
  2. Нажать **«Анализ рабочей области»**.
  3. Запустить команду `Nomos: Показать обучение (Quick Tour)` (`nomos.showTutorial`).
- **Ожидаемый результат:**
  - Инспектор автоматически находит языки проекта; если какого-то языкового пакета не хватает — предлагает его установить, а остальные языки анализирует без падения.
  - После анализа заполнены разделы Инспектора, статус-бар и дерево проблем без ошибок в Output → `Nomos`.
  - Quick Tour открывается корректно и перелистывается без битых стилей/текстов.

### TS-02. Вид архитектуры (6 паттернов), нарушения `ARCH001` и переключение видов
- **Предусловие:** Проанализирован проект с несколькими слоями (`api`, `domain`, `infrastructure` и т.п.).
- **Шаги:**
  1. Открыть панель графа (`Nomos: Показать граф зависимостей`).
  2. Убедиться, что по умолчанию открыт **Вид архитектуры**.
  3. Переключить архитектурный паттерн в выпадающем списке (`Layered`, `Onion`, `Hexagonal`, `MVC`, `Microkernel`, `Pipeline`).
  4. Переключить режим отображения через `Отображение ▾` → Граф зависимостей → Матрица DSM.
  5. Вызвать команду `Nomos: Показать в графе` (`nomos.revealInGraph`) из открытого файла редактора.
- **Ожидаемый результат:**
  - Модули распределены по цветным слоям/зонам без наложений и мультисвязей.
  - При нарушении направления зависимостей (при достаточном покрытии/уверенности) отображается красная стрелка и запись `ARCH001` в панели **Problems** и **Score**.
  - В режиме DSM отображается матрица зависимостей с подсветкой циклов.
  - `revealInGraph` фокусирует камеру на модуле активного файла и визуально выделяет его.

### TS-03. Архитектура типов и навигация `← Модули`
- **Предусловие:** Открыт граф модулей проекта с типами/классами/структурами.
- **Шаги:**
  1. Кликнуть на модуль, чтобы провалиться внутрь его типов.
  2. Проверить отображение цветных зон типов (по ролям или по файлам).
  3. Нажать кнопку возврата `← Модули` в тулбаре.
- **Ожидаемый результат:**
  - Типы сгруппированы в читаемые цветные зоны, дублирующиеся мультисвязи схлопнуты.
  - Кнопка `← Модули` возвращает на верхний уровень без потери состояния фильтрации.

### TS-04. Умное исключение сторонних библиотек и минифицированных ассетов
- **Предусловие:** Проект содержит `.gitignore`, `node_modules/` (или `vendor/`, `packages/`, `bin/`, `obj/`) и минифицированный файл `assets/bundle.min.js` (одна длинная строка).
- **Шаги:**
  1. Запустить анализ рабочей области.
  2. Вызвать команду `Nomos: Управление исключениями` (`nomos.manageExcludes`).
  3. Добавить/снять пользовательское исключение и перезапустить анализ.
- **Ожидаемый результат:**
  - Сторонние пакеты и минифицированные ассеты не попадают в список проблем и не засоряют граф.
  - Пользователь может в любой момент вернуть исключённую папку обратно через `nomos.manageExcludes`.

### TS-05. Встроенный MCP-сервер и ИИ-интеграция
- **Предусловие:** Выполнен анализ проекта в VS Code (или прогнан `nomos-ci` с созданием папки `.nomos`).
- **Шаги:**
  1. Проверить в Палитре команд VS Code → `MCP: List Servers`, что сервер `nomos.mcp` зарегистрирован.
  2. Запустить внешний MCP-сервер вручную через stdio:
     ```powershell
     node extension/out/mcp/server.js --snapshot .nomos --root . --locale ru
     ```
     и отправить JSON-RPC запрос `tools/list`.
  3. Проверить настройку `nomos.ai.uiButtons` (автоскрытие кнопок «Контекст для ИИ» / «В чат», если ИИ-провайдер не подключён).
- **Ожидаемый результат:**
  - MCP-сервер отвечает валидным JSON-RPC 2.0 и возвращает все 12 инструментов (`nomos_overview`, `nomos_score`, `nomos_findings`, `nomos_dependencies`, `nomos_cycles` и др.), 3 промпта и 5 ресурсов.
  - При отсутствии ИИ-провайдера кнопки ИИ не мешают в интерфейсе.

---

## 3. Сценарии испытаний `@nomos/sdk` и CLI `nomos` (`sdk/`)

### TS-06. Экспорт и валидация `nomos-facts.schema.json` (`1.0.0`)
- **Предусловие:** Собрана библиотека `sdk/` (`npm run build`), локально доступны анализаторы (`extension/bundle` или `--analyzers-dir` / `--download-packs`).
- **Шаги:**
  1. Выполнить экспорт на Go-проекте:
     ```powershell
     node sdk/dist/cli/index.js export --root analyzers/go --out go-facts.json
     node sdk/dist/cli/index.js validate go-facts.json
     ```
  2. Выполнить экспорт на TypeScript-проекте:
     ```powershell
     node sdk/dist/cli/index.js export --root sdk --out ts-facts.json
     node sdk/dist/cli/index.js validate ts-facts.json
     ```
  3. Повторить экспорт с флагом `--no-types`.
- **Ожидаемый результат:**
  - Код возврата `0` на всех командах.
  - В `facts.json` присутствуют `schemaVersion: "1.0.0"`, `language`, отсортированные в Ordinal-порядке `modules` (где `files` — целое число, есть `layer` и `loc`), `edges` (без `external`/`stdlib`), `types` (нормализованные `kind`: `struct|interface|class|record|func|type`), `typeEdges`, `resourceBindings`.
  - В `facts.json` **отсутствуют** поля `score`, `health`, абсолютные пути и временные метки.
  - При `--no-types` поля `types` и `typeEdges` отсутствуют, валидация проходит.

### TS-07. Извлечение `resourceBindings` (явный конфиг + статический сканер)
- **Предусловие:** В тестовом сервисе есть код с обращениями к Kafka (`Publish`), PostgreSQL (`INSERT INTO` / `SELECT ... FROM`) и Redis (`Set("user:42:cart", ...)`), а также `nomos.atlas.json` с явным `resourceBindings`.
- **Шаги:**
  1. Запустить `nomos export --config nomos.atlas.json --out facts.json`.
  2. Проверить массив `resourceBindings` в `facts.json`.
- **Ожидаемый результат:**
  - Явные привязки из `nomos.atlas.json` сохранены полностью.
  - Статический сканер нашёл топик, SQL-таблицу и нормализованный префикс Redis (`user:*`), проставив `moduleId`, `filePath:line`, `symbol` (ближайшая функция/тип) и `operation` (`publish|consume|read|write`).
  - Дубликаты удалены, массив отсортирован детерминированно.

### TS-08. Монорепозиторий (`services[]`) и полиглотный сервис
- **Предусловие:** Подготовлен `nomos.atlas.json` с массивом `services: [{ id: "svc:a", root: "..." }, { id: "svc:b", root: "..." }]`.
- **Шаги:**
  1. Запустить `nomos publish --config nomos.atlas.json --atlas-url http://localhost:8080 --version v1.0.0 --dry-run --json`.
  2. Проверить полиглотный сервис без `--language` и с явным `--language`.
- **Ожидаемый результат:**
  - В `--dry-run` режиме анализируются оба сервиса из `services[]`, HTTP-запросы не отправляются, в JSON-выводе присутствуют оба `serviceId` и их deep-link URL.
  - В полиглотном сервисе по умолчанию выбирается язык с максимальным суммарным `loc`, а при `--language` — указанный язык.

---

## 4. Сквозные интеграционные сценарии `Nomos SDK ↔ Nomos Atlas`

### TS-09. Публикация снапшота, Enterprise-заголовки и Release Snapshot
- **Предусловие:** Запущен `Nomos Atlas` (`go run ./cmd/atlas -demo -addr :8080`, при проверке Enterprise — с включённой авторизацией и workspace).
- **Шаги:**
  1. Выполнить:
     ```powershell
     node sdk/dist/cli/index.js publish \
       --atlas-url http://localhost:8080 \
       --service svc:service-a \
       --version v1.4.2 \
       --workspace default \
       --token "<test-token>" \
       --root analyzers/go \
       --snapshot-release \
       --json
     ```
  2. Проверить `GET http://localhost:8080/api/services/svc:service-a/snapshot`.
  3. Проверить `GET http://localhost:8080/api/bindings`.
  4. Проверить `GET http://localhost:8080/api/snapshots`.
  5. Открыть в браузере сгенерированный `architectureUrl` (`/?workspace=...&service=svc:service-a&view=architecture`).
- **Ожидаемый результат:**
  - HTTP `200 OK` на отправку снапшота и создание релизного снапшота.
  - `GET /api/services/svc:service-a/snapshot` возвращает `version: "v1.4.2"`, `facts.schemaVersion: "1.0.0"` и недвойную структуру `facts.modules` (без обёртки `facts.facts`).
  - `GET /api/bindings` резолвит привязки по `resourceName` со статусом `source: "explicit"`.
  - Deep-link URL сразу открывает в UI `Nomos Atlas` внутреннюю архитектуру сервиса `svc:service-a` с модулями и слоями.

---

## 5. Сценарии испытаний CI-раннера (`ci/` и `action.yml`)

### TS-10. Запуск `nomos-ci` без `nomos.json` и генерация PR-дельты
- **Предусловие:** Собрана папка `ci/` (`npm run build`).
- **Шаги:**
  1. Запустить `node ci/dist/cli.js --root analyzers/go --analyzers-dir extension/bundle --out .nomos-test --write-baseline base.json --locale ru`.
  2. Повторно запустить с `--baseline base.json --pr-comment pr.md`.
- **Ожидаемый результат:**
  - Созданы `report.md`, `report.html`, `pr-comment.md`, `summary.json`, `diff.json`, `base.json`.
  - Русская локаль применяется только к отчётам (`report.md`, `pr-comment.md`), а `facts.json` и `SARIF` остаются неизменными и детерминированными.
  - Код возврата `0` вне зависимости от числа находок.

---

## 6. Негативные и граничные сценарии

| ID | Сценарий | Шаги | Ожидаемый результат |
|---|---|---|---|
| **TS-11** | Файл с синтаксической ошибкой | Добавить битый `.go`/`.ts` файл и запустить анализ | Анализатор завершается с кодом `4` (`partial`), остальные файлы проанализированы, SDK/CI не падают аварийно. |
| **TS-12** | Отсутствующий runtime (Python < 3.10 / нет JDK 17) | Запустить анализ на проекте с `.py`/`.java` в среде без runtime | Язык аккуратно попадает в `skipped` с понятной причиной; остальные языки продолжают работать. |
| **TS-13** | Ошибка авторизации Atlas (`401`/`403`) | Вызвать `nomos publish` с неверным `--token` на защищённом Atlas | Чёткое сообщение об ошибке с подсказкой проверить `--token` / `NOMOS_ATLAS_TOKEN` и роль `editor`, код возврата `1`. |
| **TS-14** | Невалидный `facts.json` | Передать JSON без `modules` или с неверным `schemaVersion` в `nomos validate` и `nomos publish --facts` | Валидация отклоняет файл до отправки HTTP-запроса, код возврата ≠ `0`. |
| **TS-15** | Недостижимый Atlas / таймаут | Передать `--atlas-url http://127.0.0.1:19999` | Понятная сетевая ошибка, процесс завершается без зависания. |
| **TS-16** | Крупный проект (> 100 модулей) | Прогнать анализ и открыть граф в VS Code / `nomos export` | VS Code предлагает режим матрицы DSM для разгрузки спагетти; `nomos export` укладывается в таймаут и выдаёт валидный `facts.json`. |

---

## 7. Чек-лист приёмки релиза (`Go / No-Go`)

Перед публикацией новой версии (`extension/`, `sdk/`, `ci/`):
- [ ] `conformance/runner`: `npm run all` проходит на всех 8 языках.
- [ ] `extension/`: `npm test`, `npm run check-boundary`, `npm run check-l10n` — без ошибок.
- [ ] `sdk/`: `npm run typecheck`, `npm run build`, `npm test` — без ошибок.
- [ ] `ci/`: `npm run typecheck`, `npm run build`, `npm test` — без ошибок.
- [ ] Пройден живой E2E-сценарий **TS-09** (`nomos export` → `nomos validate` → `nomos publish --snapshot-release` против `Nomos Atlas`).
- [ ] Пройден ручной smoke-test **TS-01** и **TS-02** в VS Code на реальном репозитории.
- [ ] В релизных артефактах отсутствуют локальные пути, секреты и отладочные файлы.
