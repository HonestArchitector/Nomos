import fs from "node:fs";
import path from "node:path";
import type { AtlasResourceBinding } from "./atlasFacts.ts";

export type LayerRules = Record<string, string>;

export interface ServiceConfig {
  /** Target service ID in Nomos Atlas (e.g. `svc:orders`). */
  id: string;
  /** Relative or absolute path to the service root directory. */
  root: string;
  /** Primary language override (e.g. `go`, `csharp`, `typescript`). */
  language?: string;
  /** Include types and typeEdges for Modules + Types drill-down (default: true). */
  includeTypes?: boolean;
  /** Glob/prefix rules mapping module paths to architectural layers. */
  layerRules?: LayerRules;
  /** Explicit resource bindings (merged with static scanner results). */
  resourceBindings?: AtlasResourceBinding[];
  /** Optional path to a Nomos workspace config (`nomos.json`). */
  workspaceConfig?: string;
  /** Extra glob patterns to exclude from scanning. */
  exclude?: string[];
}

export interface NomosAtlasConfig {
  atlasUrl?: string;
  workspace?: string;
  token?: string;
  serviceId?: string;
  root?: string;
  language?: string;
  includeTypes?: boolean;
  scanBindings?: boolean;
  layerRules?: LayerRules;
  resourceBindings?: AtlasResourceBinding[];
  workspaceConfig?: string;
  exclude?: string[];
  analyzersDir?: string;
  downloadPacks?: boolean;
  release?: string;
  cacheDir?: string;
  /** Multi-service monorepo manifest: each entry is analyzed and published independently. */
  services?: ServiceConfig[];
}

export interface ResolvedServiceTarget {
  id: string;
  root: string;
  language?: string;
  includeTypes: boolean;
  scanBindings: boolean;
  layerRules: LayerRules;
  resourceBindings: AtlasResourceBinding[];
  workspaceConfig?: string;
  exclude: string[];
}

/** Reads `nomos.atlas.json` (if present) and resolves relative paths against its directory. */
export function loadAtlasConfig(configPath?: string, cwd: string = process.cwd()): {
  config: NomosAtlasConfig;
  baseDir: string;
  filePath?: string;
} {
  const candidate = configPath
    ? path.resolve(cwd, configPath)
    : path.resolve(cwd, "nomos.atlas.json");

  if (!fs.existsSync(candidate)) {
    if (configPath) {
      throw new Error(`config file not found: ${configPath}`);
    }
    return { config: {}, baseDir: path.resolve(cwd) };
  }

  const raw = JSON.parse(fs.readFileSync(candidate, "utf8")) as unknown;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`invalid config in ${candidate}: expected a JSON object`);
  }

  return {
    config: raw as NomosAtlasConfig,
    baseDir: path.dirname(candidate),
    filePath: candidate,
  };
}

/**
 * Expands a single-service or monorepo config into concrete service targets.
 * CLI overrides take precedence over config file and environment variables.
 */
export function resolveServiceTargets(
  config: NomosAtlasConfig,
  baseDir: string,
  overrides: {
    root?: string;
    serviceId?: string;
    language?: string;
    includeTypes?: boolean;
    scanBindings?: boolean;
    workspaceConfig?: string;
  } = {},
  env: NodeJS.ProcessEnv = process.env,
): ResolvedServiceTarget[] {
  const defaultIncludeTypes = overrides.includeTypes ?? config.includeTypes ?? true;
  const defaultScanBindings = overrides.scanBindings ?? config.scanBindings ?? true;

  if (Array.isArray(config.services) && config.services.length > 0 && !overrides.root && !overrides.serviceId) {
    return config.services.map((svc) => ({
      id: svc.id,
      root: path.resolve(baseDir, svc.root),
      language: overrides.language ?? svc.language ?? config.language,
      includeTypes: svc.includeTypes ?? defaultIncludeTypes,
      scanBindings: defaultScanBindings,
      layerRules: { ...(config.layerRules ?? {}), ...(svc.layerRules ?? {}) },
      resourceBindings: [...(config.resourceBindings ?? []), ...(svc.resourceBindings ?? [])],
      workspaceConfig: svc.workspaceConfig
        ? path.resolve(baseDir, svc.workspaceConfig)
        : config.workspaceConfig
          ? path.resolve(baseDir, config.workspaceConfig)
          : undefined,
      exclude: [...(config.exclude ?? []), ...(svc.exclude ?? [])],
    }));
  }

  const resolvedRoot = path.resolve(
    overrides.root ? process.cwd() : baseDir,
    overrides.root ?? config.root ?? ".",
  );
  const serviceId =
    overrides.serviceId ??
    env.NOMOS_SERVICE_ID ??
    config.serviceId ??
    defaultServiceIdFromPath(resolvedRoot);

  return [
    {
      id: serviceId,
      root: resolvedRoot,
      language: overrides.language ?? config.language,
      includeTypes: defaultIncludeTypes,
      scanBindings: defaultScanBindings,
      layerRules: { ...(config.layerRules ?? {}) },
      resourceBindings: [...(config.resourceBindings ?? [])],
      workspaceConfig: overrides.workspaceConfig
        ? path.resolve(process.cwd(), overrides.workspaceConfig)
        : config.workspaceConfig
          ? path.resolve(baseDir, config.workspaceConfig)
          : undefined,
      exclude: [...(config.exclude ?? [])],
    },
  ];
}

function defaultServiceIdFromPath(rootDir: string): string {
  const base = path.basename(rootDir).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `svc:${base || "service"}`;
}
