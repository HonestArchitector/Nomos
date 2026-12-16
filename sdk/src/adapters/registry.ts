import type {
  AdapterFailure,
  AdapterOptions,
  AdapterResult,
  AdapterRun,
  LanguageAdapter,
  SkippedLanguage,
} from "./types.ts";
import { NativeNomosAdapter } from "./nativeAdapter.ts";

/**
 * Registry of language adapters. Ships with `NativeNomosAdapter` (Go, C#, TS/JS,
 * Python, Java, Kotlin, Ruby) and allows registering custom adapters (e.g. Rust).
 */
export class AdapterRegistry {
  private readonly adapters: LanguageAdapter[];

  constructor(adapters: LanguageAdapter[] = [new NativeNomosAdapter()]) {
    this.adapters = [...adapters];
  }

  register(adapter: LanguageAdapter): void {
    this.adapters.push(adapter);
  }

  async analyze(options: AdapterOptions): Promise<AdapterResult> {
    const runs: AdapterRun[] = [];
    const skipped: SkippedLanguage[] = [];
    const failures: AdapterFailure[] = [];

    for (const adapter of this.adapters) {
      const res = await adapter.analyze(options);
      runs.push(...res.runs);
      skipped.push(...res.skipped);
      failures.push(...res.failures);
    }

    return { runs, skipped, failures };
  }
}

/**
 * Picks the primary language run for a service:
 * 1. Explicit `preferredLanguage` if provided and present.
 * 2. Otherwise the run with the highest total module LOC (deterministic tie-break by language name).
 */
export function selectPrimaryRun(runs: readonly AdapterRun[], preferredLanguage?: string): AdapterRun | undefined {
  if (runs.length === 0) return undefined;
  if (preferredLanguage) {
    const exact = runs.find((r) => r.language === preferredLanguage);
    if (exact) return exact;
  }

  const totalLoc = (run: AdapterRun): number =>
    run.facts.modules.reduce((sum, m) => sum + (m.loc ?? 0), 0);

  return [...runs].sort((a, b) => {
    const diff = totalLoc(b) - totalLoc(a);
    if (diff !== 0) return diff;
    return a.language < b.language ? -1 : a.language > b.language ? 1 : 0;
  })[0];
}
