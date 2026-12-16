import { AdapterRegistry, selectPrimaryRun } from "./adapters/registry.ts";
import type {
  AdapterFailure,
  AdapterOptions,
  LanguageAdapter,
  SkippedLanguage,
} from "./adapters/types.ts";
import { validateAtlasFacts, type AtlasFacts, type AtlasResourceBinding } from "./domain/atlasFacts.ts";
import type { LayerRules } from "./domain/config.ts";
import type { NomosFacts } from "./domain/nomosFacts.ts";
import { mapNomosToAtlasFacts } from "./transform/mapper.ts";

export { AdapterRegistry, selectPrimaryRun } from "./adapters/registry.ts";
export { NativeNomosAdapter } from "./adapters/nativeAdapter.ts";
export type {
  AdapterFailure,
  AdapterOptions,
  AdapterResult,
  AdapterRun,
  LanguageAdapter,
  SkippedLanguage,
} from "./adapters/types.ts";

export {
  ATLAS_FACTS_SCHEMA_VERSION,
  validateAtlasFacts,
  type AtlasEdge,
  type AtlasFacts,
  type AtlasModule,
  type AtlasResourceBinding,
  type AtlasSnapshotEnvelope,
  type AtlasType,
  type AtlasTypeEdge,
  type AtlasTypeKind,
} from "./domain/atlasFacts.ts";

export {
  loadAtlasConfig,
  resolveServiceTargets,
  type LayerRules,
  type NomosAtlasConfig,
  type ResolvedServiceTarget,
  type ServiceConfig,
} from "./domain/config.ts";

export type {
  NomosDependencyFact,
  NomosFacts,
  NomosFileFact,
  NomosFunctionFact,
  NomosLocation,
  NomosModuleFact,
  NomosTypeFact,
} from "./domain/nomosFacts.ts";

export { classifyModuleLayer, type StandardLayer } from "./transform/layers.ts";
export { mapNomosToAtlasFacts, normalizeAtlasTypeKind, type MapFactsOptions } from "./transform/mapper.ts";
export {
  extractResourceBindings,
  normalizeRedisKeyPrefix,
  type ExtractBindingsOptions,
} from "./transform/resourceBindings.ts";

export {
  AtlasClient,
  AtlasHttpError,
  type AtlasClientOptions,
  type CreateReleaseSnapshotResponse,
  type PublishSnapshotResponse,
} from "./atlas/client.ts";

export {
  buildAtlasDeepLinks,
  buildFocusUrl,
  buildServiceArchitectureUrl,
  type AtlasDeepLinks,
  type FocusLinkOptions,
  type ServiceArchitectureLinkOptions,
} from "./atlas/deeplinks.ts";

export interface AnalyzeServiceOptions extends AdapterOptions {
  includeTypes?: boolean;
  scanBindings?: boolean;
  layerRules?: LayerRules;
  explicitBindings?: readonly AtlasResourceBinding[];
  adapters?: LanguageAdapter[];
}

export interface AnalyzeServiceResult {
  facts: AtlasFacts;
  rawFacts: NomosFacts;
  language: string;
  partial: boolean;
  skipped: SkippedLanguage[];
  failures: AdapterFailure[];
}

/**
 * High-level SDK entry point: discovers and runs language analyzers on `root`,
 * maps the primary language output to `nomos-facts.schema.json` (1.0.0),
 * extracts layers and `resourceBindings`, and validates the result.
 */
export async function analyzeService(options: AnalyzeServiceOptions): Promise<AnalyzeServiceResult> {
  const registry = new AdapterRegistry(options.adapters);
  const { runs, skipped, failures } = await registry.analyze(options);

  const primary = selectPrimaryRun(runs, options.language);
  if (!primary) {
    const details = [
      ...failures.map((f) => `${f.language}: ${f.message}`),
      ...skipped.map((s) => `${s.language}: ${s.reason}`),
    ];
    throw new Error(
      details.length > 0
        ? `no analyzer produced facts for ${options.root} (${details.join("; ")})`
        : `no supported source files found in ${options.root}`,
    );
  }

  const facts = mapNomosToAtlasFacts(primary.facts, {
    root: options.root,
    includeTypes: options.includeTypes,
    scanBindings: options.scanBindings,
    layerRules: options.layerRules,
    explicitBindings: options.explicitBindings,
  });

  const invalid = validateAtlasFacts(facts);
  if (invalid) {
    throw new Error(`generated facts failed schema validation: ${invalid}`);
  }

  return {
    facts,
    rawFacts: primary.facts,
    language: primary.language,
    partial: primary.partial,
    skipped,
    failures,
  };
}
