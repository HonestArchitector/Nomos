import { globToRegExp } from "../adapters/nativeAdapter.ts";
import type { LayerRules } from "../domain/config.ts";
import type { NomosModuleFact } from "../domain/nomosFacts.ts";

export type StandardLayer = "api" | "application" | "domain" | "infrastructure";

const LAYER_TOKENS: Record<StandardLayer, ReadonlySet<string>> = {
  api: new Set([
    "api", "apis", "http", "https", "rest", "grpc", "graphql", "web", "ui", "view", "views",
    "controller", "controllers", "handler", "handlers", "route", "routes", "router",
    "endpoint", "endpoints", "presentation", "transport", "cli", "cmd", "entrypoint", "entrypoints",
  ]),
  application: new Set([
    "app", "application", "usecase", "usecases", "service", "services",
    "orchestrator", "orchestration", "workflow", "workflows", "command", "commands",
    "query", "queries", "mediator", "facade", "interactor", "interactors",
  ]),
  domain: new Set([
    "domain", "core", "model", "models", "entity", "entities",
    "aggregate", "aggregates", "valueobject", "valueobjects", "policy", "policies",
    "contract", "contracts", "port", "ports", "spec", "types",
  ]),
  infrastructure: new Set([
    "infra", "infrastructure", "db", "database", "sql", "postgres", "postgresql", "mysql", "sqlite", "mongo",
    "store", "storage", "persistence", "repo", "repository", "repositories", "dao", "dal",
    "redis", "cache", "caching", "kafka", "rabbit", "rabbitmq", "amqp", "nats", "sqs", "pubsub",
    "broker", "queue", "queues", "messaging", "eventbus", "ingest", "adapter", "adapters",
    "client", "clients", "gateway", "gateways", "external", "provider", "providers",
    "driver", "drivers", "config", "telemetry", "observability", "auth", "mcp",
  ]),
};

function tokenize(text: string): string[] {
  return text
    .replaceAll("\\", "/")
    .replace(/([a-z0-9])([A-Z])/g, "$1/$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

function commonFolder(files: readonly string[]): string {
  if (files.length === 0) return "";
  const dirs = files.map((f) => {
    const norm = f.replaceAll("\\", "/");
    const idx = norm.lastIndexOf("/");
    return idx >= 0 ? norm.slice(0, idx) : "";
  });
  return dirs.sort()[0] ?? "";
}

function matchExplicitRule(moduleId: string, folder: string, rules: LayerRules): string | undefined {
  const candidates = [moduleId.replaceAll("\\", "/"), folder.replaceAll("\\", "/")].filter(Boolean);
  // Deterministic rule order: longer/more specific patterns first, then ordinal.
  const entries = Object.entries(rules).sort(([a], [b]) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
  for (const [pattern, layer] of entries) {
    const trimmed = pattern.trim();
    const targetLayer = layer.trim().toLowerCase();
    if (!trimmed || !targetLayer) continue;
    const isGlob = trimmed.includes("*") || trimmed.includes("?");
    const re = isGlob ? globToRegExp(trimmed) : undefined;
    for (const candidate of candidates) {
      if (re ? re.test(candidate) : candidate === trimmed || candidate.startsWith(`${trimmed}/`)) {
        return targetLayer;
      }
    }
  }
  return undefined;
}

/**
 * Deterministically classifies a module into an architectural layer
 * (`api`, `application`, `domain`, `infrastructure`, or a custom layer from `layerRules`).
 * Returns `undefined` when no strong signal exists (facts without forced guesses).
 */
export function classifyModuleLayer(
  mod: NomosModuleFact,
  layerRules: LayerRules = {},
): string | undefined {
  const folder = commonFolder(mod.files);

  // 1. Explicit user rules always win.
  const explicit = matchExplicitRule(mod.id, folder, layerRules);
  if (explicit) return explicit;

  // 2. Token-based classification on module ID, name, and folder.
  const tokens = tokenize(`${mod.id}/${mod.name}/${folder}`);
  const scores: Record<StandardLayer, number> = {
    api: 0,
    application: 0,
    domain: 0,
    infrastructure: 0,
  };

  for (const token of tokens) {
    for (const layer of Object.keys(LAYER_TOKENS) as StandardLayer[]) {
      if (LAYER_TOKENS[layer].has(token)) {
        scores[layer] += 1;
      }
    }
  }

  const ranked = (Object.entries(scores) as [StandardLayer, number][])
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1]);

  if (ranked.length > 0) {
    return ranked[0][0];
  }

  // 3. Conservative topology fallback using coupling metrics (ca/ce).
  const ca = mod.metrics?.ca ?? null;
  const ce = mod.metrics?.ce ?? null;
  if (ca !== null && ce !== null) {
    if (ca >= 2 && ce === 0) return "domain";
    if (ca === 0 && ce >= 2) return "api";
  }

  return undefined;
}
