/**
 * Minimal typed view of Nomos analyzer output (`contracts/facts.schema.json` 1.3.0).
 * Keeps the SDK decoupled from IDE/Score fields while preserving all structural facts.
 */

export interface NomosLocation {
  file: string;
  startLine: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
}

export interface NomosFileFact {
  path: string;
  loc: number;
  lines: number;
  module?: string;
  parsed?: boolean;
}

export interface NomosModuleFact {
  id: string;
  name: string;
  files: string[];
  loc: number;
  metrics?: {
    ca?: number | null;
    ce?: number | null;
    instability?: number | null;
    abstractness?: number | null;
    [key: string]: number | null | undefined;
  };
}

export interface NomosTypeFact {
  id: string;
  name: string;
  module: string;
  kind: string;
  isAbstract: boolean;
  location: NomosLocation;
}

export interface NomosFunctionFact {
  id: string;
  name: string;
  module: string;
  type?: string;
  kind?: string;
  location: NomosLocation;
}

export interface NomosDependencyFact {
  from: string;
  to: string;
  kind: "import" | "inheritance" | "call" | "type-ref" | string;
  phase: "runtime" | "type-only" | string;
  external?: boolean;
  stdlib?: boolean;
  count?: number;
  location?: NomosLocation;
}

export interface NomosFacts {
  schemaVersion: string;
  analyzer: {
    name: string;
    version: string;
    language: string;
    semantic?: boolean;
  };
  files: NomosFileFact[];
  modules: NomosModuleFact[];
  types: NomosTypeFact[];
  functions: NomosFunctionFact[];
  dependencies: NomosDependencyFact[];
}
