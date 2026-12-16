import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";

export const ATLAS_FACTS_SCHEMA_VERSION = "1.0.0" as const;

export type AtlasTypeKind = "struct" | "interface" | "class" | "record" | "func" | "type";

export interface AtlasModule {
  id: string;
  layer?: string;
  files?: number;
  loc?: number;
}

export interface AtlasEdge {
  from: string;
  to: string;
  kind?: string;
}

export interface AtlasType {
  id: string;
  name: string;
  kind?: AtlasTypeKind;
  moduleId: string;
}

export interface AtlasTypeEdge {
  from: string;
  to: string;
  kind?: string;
}

export interface AtlasResourceBinding {
  resourceId?: string;
  resourceName: string;
  moduleId: string;
  filePath?: string;
  symbol?: string;
  operation?: string;
}

/** Platform-independent architecture facts contract (`nomos-facts.schema.json` 1.0.0). */
export interface AtlasFacts {
  schemaVersion: typeof ATLAS_FACTS_SCHEMA_VERSION;
  language?: string;
  modules: AtlasModule[];
  edges?: AtlasEdge[];
  types?: AtlasType[];
  typeEdges?: AtlasTypeEdge[];
  resourceBindings?: AtlasResourceBinding[];
}

/** Request payload for `POST /api/services/{serviceId}/snapshot`. */
export interface AtlasSnapshotEnvelope {
  version: string;
  language?: string;
  facts: AtlasFacts;
}

type ValidatorFn = (document: unknown) => string | undefined;

let cachedValidator: ValidatorFn | undefined;

function resolveSchemaPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../contracts/nomos-facts.schema.json"),
    path.resolve(here, "../../../contracts/nomos-facts.schema.json"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`nomos-facts.schema.json not found in: ${candidates.join(", ")}`);
}

/** Validates any JSON value against `contracts/nomos-facts.schema.json` (1.0.0). */
export function validateAtlasFacts(document: unknown): string | undefined {
  if (!cachedValidator) {
    const ajv = new Ajv2020({ allErrors: false, strict: false });
    const schema = JSON.parse(fs.readFileSync(resolveSchemaPath(), "utf8"));
    const validate = ajv.compile(schema);
    cachedValidator = (doc: unknown) =>
      validate(doc) ? undefined : `nomos-facts: ${ajv.errorsText(validate.errors)}`;
  }
  return cachedValidator(document);
}
