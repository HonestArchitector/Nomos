import type { NomosFacts } from "../domain/nomosFacts.ts";

export interface AdapterOptions {
  root: string;
  /** Optional filter to run only a specific language (e.g. "go", "csharp"). */
  language?: string;
  /** Optional path to a Nomos workspace config (`nomos.json`). */
  workspaceConfig?: string;
  /** Additional glob patterns to exclude from language detection. */
  exclude?: string[];
  /** Local directories containing `analyzers.json`, unpacked packs, or `.vsix` files. */
  analyzersDirs?: string[];
  /** Download missing language packs from GitHub Releases into cacheDir. */
  downloadPacks?: boolean;
  /** GitHub release tag (e.g. "v0.4.1" or "latest"). */
  release?: string;
  /** Cache directory for downloaded language packs. */
  cacheDir?: string;
  /** Per-analyzer timeout in seconds (default: 300). */
  timeoutSeconds?: number;
}

export interface AdapterRun {
  language: string;
  facts: NomosFacts;
  partial: boolean;
}

export interface SkippedLanguage {
  language: string;
  reason: string;
}

export interface AdapterFailure {
  language: string;
  message: string;
}

export interface AdapterResult {
  runs: AdapterRun[];
  skipped: SkippedLanguage[];
  failures: AdapterFailure[];
}

/**
 * Extension point for plugging in language analyzers (native Nomos analyzers,
 * future Rust adapter, or custom static analyzers).
 */
export interface LanguageAdapter {
  readonly name: string;
  analyze(options: AdapterOptions): Promise<AdapterResult>;
}
