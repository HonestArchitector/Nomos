import {
  ATLAS_FACTS_SCHEMA_VERSION,
  type AtlasEdge,
  type AtlasFacts,
  type AtlasModule,
  type AtlasResourceBinding,
  type AtlasType,
  type AtlasTypeEdge,
  type AtlasTypeKind,
} from "../domain/atlasFacts.ts";
import type { LayerRules } from "../domain/config.ts";
import type { NomosFacts } from "../domain/nomosFacts.ts";
import { classifyModuleLayer } from "./layers.ts";
import { extractResourceBindings } from "./resourceBindings.ts";

export interface MapFactsOptions {
  /** Root directory on disk (used for static resourceBindings scanning when `scanBindings` is enabled). */
  root?: string;
  /** Include `types` and `typeEdges` for Modules + Types drill-down (default: true). */
  includeTypes?: boolean;
  /** Scan source files for Kafka/RabbitMQ/SQL/Redis bindings (default: true when `root` is set). */
  scanBindings?: boolean;
  /** Explicit module-to-layer mapping rules. */
  layerRules?: LayerRules;
  /** Explicit resource bindings to merge into `resourceBindings`. */
  explicitBindings?: readonly AtlasResourceBinding[];
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Normalizes open-set Nomos type kinds into the closed enum of `nomos-facts.schema.json` (1.0.0). */
export function normalizeAtlasTypeKind(rawKind: string): AtlasTypeKind {
  switch (rawKind.toLowerCase()) {
    case "struct":
      return "struct";
    case "interface":
    case "protocol":
    case "trait":
      return "interface";
    case "class":
      return "class";
    case "record":
      return "record";
    case "func":
    case "function":
      return "func";
    default:
      return "type";
  }
}

/**
 * Pure, deterministic transformation from Nomos analyzer output (`facts.schema.json` 1.3.0)
 * to the platform-independent Nomos Atlas contract (`nomos-facts.schema.json` 1.0.0).
 */
export function mapNomosToAtlasFacts(
  rawFacts: NomosFacts,
  options: MapFactsOptions = {},
): AtlasFacts {
  const includeTypes = options.includeTypes ?? true;
  const layerRules = options.layerRules ?? {};

  const moduleIds = new Set<string>();
  const modules: AtlasModule[] = rawFacts.modules
    .map((m) => {
      moduleIds.add(m.id);
      const layer = classifyModuleLayer(m, layerRules);
      return {
        id: m.id,
        ...(layer ? { layer } : {}),
        files: m.files.length,
        loc: m.loc,
      };
    })
    .sort((a, b) => compareStrings(a.id, b.id));

  const typeIds = new Set<string>();
  const types: AtlasType[] = includeTypes
    ? rawFacts.types
        .filter((t) => moduleIds.has(t.module))
        .map((t) => {
          typeIds.add(t.id);
          return {
            id: t.id,
            name: t.name,
            kind: normalizeAtlasTypeKind(t.kind),
            moduleId: t.module,
          };
        })
        .sort((a, b) => compareStrings(a.id, b.id))
    : [];

  const edgeKeys = new Set<string>();
  const edges: AtlasEdge[] = [];
  const typeEdgeKeys = new Set<string>();
  const typeEdges: AtlasTypeEdge[] = [];

  for (const dep of rawFacts.dependencies) {
    if (dep.external || dep.stdlib) continue;
    if (dep.from === dep.to) continue;

    if (moduleIds.has(dep.from) && moduleIds.has(dep.to)) {
      const key = `${dep.from}|${dep.to}|${dep.kind}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push({ from: dep.from, to: dep.to, ...(dep.kind ? { kind: dep.kind } : {}) });
      }
    } else if (includeTypes && typeIds.has(dep.from) && typeIds.has(dep.to)) {
      const key = `${dep.from}|${dep.to}|${dep.kind}`;
      if (!typeEdgeKeys.has(key)) {
        typeEdgeKeys.add(key);
        typeEdges.push({ from: dep.from, to: dep.to, ...(dep.kind ? { kind: dep.kind } : {}) });
      }
    }
  }

  edges.sort(
    (a, b) =>
      compareStrings(a.from, b.from) ||
      compareStrings(a.to, b.to) ||
      compareStrings(a.kind ?? "", b.kind ?? ""),
  );

  typeEdges.sort(
    (a, b) =>
      compareStrings(a.from, b.from) ||
      compareStrings(a.to, b.to) ||
      compareStrings(a.kind ?? "", b.kind ?? ""),
  );

  const resourceBindings = extractResourceBindings(rawFacts, {
    root: options.root,
    explicitBindings: options.explicitBindings,
    scanSourceFiles: options.scanBindings,
  });

  return {
    schemaVersion: ATLAS_FACTS_SCHEMA_VERSION,
    ...(rawFacts.analyzer?.language ? { language: rawFacts.analyzer.language } : {}),
    modules,
    ...(edges.length > 0 ? { edges } : {}),
    ...(includeTypes && types.length > 0 ? { types } : {}),
    ...(includeTypes && typeEdges.length > 0 ? { typeEdges } : {}),
    ...(resourceBindings.length > 0 ? { resourceBindings } : {}),
  };
}
