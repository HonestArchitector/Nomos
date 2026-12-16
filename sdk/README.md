# `@nomos/sdk` — Platform-Independent Nomos Architecture SDK & CLI

Platform-independent static architecture library and CLI for exporting [`nomos-facts.schema.json`](contracts/nomos-facts.schema.json) (`1.0.0`) and publishing service snapshots to **Nomos Atlas** from any repository or CI/CD pipeline (GitHub Actions, GitLab CI, Jenkins, Azure DevOps) — without an IDE and without subjective scores or pass/fail verdicts.

Supported languages out of the box (via Nomos native analyzers): **Go, C#, TypeScript, JavaScript, Python, Java, Kotlin, Ruby**, plus a clean `LanguageAdapter` extension point for additional languages (such as Rust).

---

## Quick Start (CLI)

### 1. Export `facts.json` locally
```bash
npx @nomos/sdk export --root . --out facts.json --download-packs
```

### 2. Validate `facts.json` against `nomos-facts.schema.json` (`1.0.0`)
```bash
npx @nomos/sdk validate facts.json
```

### 3. Publish to Nomos Atlas (with Enterprise headers & Release Snapshot)
```bash
npx @nomos/sdk publish \
  --atlas-url https://atlas.internal \
  --service svc:orders \
  --version v1.4.2 \
  --workspace production \
  --token "$NOMOS_ATLAS_TOKEN" \
  --download-packs \
  --snapshot-release
```

Output includes canonical deep-link URLs for PR comments and CI logs:
- `https://atlas.internal/?workspace=production&service=svc%3Aorders&view=architecture`
- `https://atlas.internal/?workspace=production&focus=svc%3Aorders`

---

## Configuration (`nomos.atlas.json`)

### Single-Service Repository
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

### Multi-Service Monorepo
```json
{
  "atlasUrl": "https://atlas.internal",
  "workspace": "production",
  "services": [
    { "id": "svc:orders", "root": "services/orders", "language": "go" },
    { "id": "svc:billing", "root": "services/billing", "language": "csharp" }
  ]
}
```
Running `nomos publish --version v2.0.0 --snapshot-release` analyzes and publishes every service in `services[]` and records a single release topology snapshot (`POST /api/snapshots`).

---

## Programmatic SDK API

```ts
import {
  analyzeService,
  AtlasClient,
  buildAtlasDeepLinks,
} from "@nomos/sdk";

const { facts, language } = await analyzeService({
  root: "./services/orders",
  downloadPacks: true,
  layerRules: { "internal/api*": "api" },
});

const atlas = new AtlasClient({
  baseUrl: process.env.NOMOS_ATLAS_URL!,
  workspace: "production",
  token: process.env.NOMOS_ATLAS_TOKEN,
});

await atlas.publishServiceSnapshot("svc:orders", {
  version: "v1.4.2",
  language,
  facts,
});

const links = buildAtlasDeepLinks(process.env.NOMOS_ATLAS_URL!, "svc:orders", "production");
console.log(links.architectureUrl);
```

---

## CI/CD Examples

### GitHub Actions
```yaml
- name: Publish architecture facts to Nomos Atlas
  env:
    NOMOS_ATLAS_URL: ${{ secrets.ATLAS_URL }}
    NOMOS_ATLAS_TOKEN: ${{ secrets.ATLAS_TOKEN }}
  run: |
    npx @nomos/sdk publish \
      --service svc:orders \
      --version "${{ github.sha }}" \
      --workspace production \
      --download-packs
```

### GitLab CI (Docker)
```yaml
atlas-publish:
  image: ghcr.io/honestarchitector/nomos-sdk:latest
  script:
    - nomos publish --atlas-url "$ATLAS_URL" --token "$ATLAS_TOKEN" --service svc:orders --version "$CI_COMMIT_SHORT_SHA" --download-packs
```
