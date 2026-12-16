#!/usr/bin/env node
/**
 * Platform-independent Nomos CLI for exporting `nomos-facts.schema.json` (1.0.0)
 * and publishing architecture snapshots to Nomos Atlas.
 * Strictly factual: no scores, no pass/fail thresholds (D-021).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AtlasClient,
  analyzeService,
  buildAtlasDeepLinks,
  loadAtlasConfig,
  resolveServiceTargets,
  validateAtlasFacts,
  type AtlasFacts,
} from "../index.ts";

const USAGE = `Usage: nomos <command> [options]

Commands:
  export    Analyze a service and write nomos-facts.schema.json (1.0.0)
  publish   Analyze (or load --facts) and publish snapshot(s) to Nomos Atlas
  snapshot  Record a release-level topology snapshot in Nomos Atlas (POST /api/snapshots)
  validate  Validate a facts.json file against nomos-facts.schema.json (1.0.0)

Common options:
  --root <dir>              Service root directory (default: .)
  --config <file>           Path to nomos.atlas.json
  --workspace-config <file> Path to nomos.json (optional)
  --language <lang>         Primary language override (go, csharp, typescript, java, python, ...)
  --analyzers-dir <dir>     Local directory with analyzers.json, unpacked packs, or .vsix files
  --download-packs          Download missing language packs from GitHub Releases
  --release <tag>           GitHub release tag for --download-packs (default: latest)
  --cache-dir <dir>         Cache directory for downloaded packs
  --no-types                Omit types and typeEdges from exported facts.json
  --no-bindings             Disable static resourceBindings source scanner
  --json                    Print machine-readable JSON summary

Export options:
  --out <file>              Output path for facts.json (default: facts.json, or '-' for stdout)

Publish options:
  --atlas-url <url>         Nomos Atlas base URL (or NOMOS_ATLAS_URL)
  --service <id>            Target service ID (or NOMOS_SERVICE_ID)
  --version <ver>           Service version / git SHA (default: latest)
  --workspace <ws>          Enterprise workspace header X-Atlas-Workspace (or NOMOS_ATLAS_WORKSPACE)
  --token <token>           Bearer / API token (or NOMOS_ATLAS_TOKEN)
  --facts <file>            Publish a pre-generated facts.json instead of running analyzers
  --snapshot-release        Also call POST /api/snapshots with { "label": "<version>" }
  --dry-run                 Analyze and validate without sending HTTP requests

Snapshot options:
  --atlas-url <url>         Nomos Atlas base URL (or NOMOS_ATLAS_URL)
  --label <version>         Release snapshot label (required)
  --workspace <ws>          Enterprise workspace header X-Atlas-Workspace
  --token <token>           Bearer / API token
`;

interface ParsedArgs {
  command?: string;
  positional: string[];
  values: Record<string, string>;
  flags: Set<string>;
}

const VALUE_FLAGS = new Set([
  "root", "out", "config", "workspace-config", "language", "analyzers-dir",
  "release", "cache-dir", "atlas-url", "service", "version", "workspace",
  "token", "facts", "label",
]);

const BOOL_FLAGS = new Set([
  "download-packs", "no-types", "no-bindings", "snapshot-release", "dry-run", "json", "help",
]);

function parseArgs(argv: string[]): ParsedArgs | undefined {
  const parsed: ParsedArgs = { positional: [], values: {}, flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      parsed.flags.add("help");
      continue;
    }
    if (!arg.startsWith("--")) {
      if (!parsed.command) parsed.command = arg;
      else parsed.positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (BOOL_FLAGS.has(name)) {
      parsed.flags.add(name);
      continue;
    }
    if (VALUE_FLAGS.has(name)) {
      const value = argv[++i];
      if (value === undefined) return undefined;
      parsed.values[name] = value;
      continue;
    }
    return undefined;
  }
  return parsed;
}

async function runExport(args: ParsedArgs): Promise<number> {
  const { config, baseDir } = loadAtlasConfig(args.values.config);
  const targets = resolveServiceTargets(config, baseDir, {
    root: args.values.root,
    serviceId: args.values.service,
    language: args.values.language,
    includeTypes: args.flags.has("no-types") ? false : undefined,
    scanBindings: args.flags.has("no-bindings") ? false : undefined,
    workspaceConfig: args.values["workspace-config"],
  });

  const analyzersDir = args.values["analyzers-dir"] ?? config.analyzersDir;
  const downloadPacks = args.flags.has("download-packs") || config.downloadPacks === true;
  const release = args.values.release ?? config.release;
  const cacheDir = args.values["cache-dir"] ?? config.cacheDir;

  const target = targets[0];
  const result = await analyzeService({
    root: target.root,
    language: target.language,
    workspaceConfig: target.workspaceConfig,
    exclude: target.exclude,
    analyzersDirs: analyzersDir ? [analyzersDir] : [],
    downloadPacks,
    release,
    cacheDir,
    includeTypes: target.includeTypes,
    scanBindings: target.scanBindings,
    layerRules: target.layerRules,
    explicitBindings: target.resourceBindings,
  });

  const json = JSON.stringify(result.facts, null, 2) + "\n";
  const outPath = args.values.out ?? "facts.json";
  if (outPath === "-") {
    process.stdout.write(json);
  } else {
    const resolvedOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, json, "utf8");
    console.log(
      `exported ${outPath} (${result.language}: ${result.facts.modules.length} modules, ` +
      `${result.facts.edges?.length ?? 0} edges, ${result.facts.types?.length ?? 0} types, ` +
      `${result.facts.resourceBindings?.length ?? 0} bindings)`,
    );
  }
  return 0;
}

async function runPublish(args: ParsedArgs): Promise<number> {
  const { config, baseDir } = loadAtlasConfig(args.values.config);
  const atlasUrl = args.values["atlas-url"] ?? process.env.NOMOS_ATLAS_URL ?? config.atlasUrl;
  const workspace = args.values.workspace ?? process.env.NOMOS_ATLAS_WORKSPACE ?? config.workspace;
  const token = args.values.token ?? process.env.NOMOS_ATLAS_TOKEN ?? config.token;
  const version = args.values.version ?? process.env.NOMOS_VERSION ?? "latest";
  const dryRun = args.flags.has("dry-run");
  const asJson = args.flags.has("json");

  if (!atlasUrl) {
    console.error("error: --atlas-url (or NOMOS_ATLAS_URL / atlasUrl in nomos.atlas.json) is required");
    return 2;
  }

  const client = new AtlasClient({ baseUrl: atlasUrl, workspace, token });
  const published: {
    serviceId: string;
    version: string;
    language?: string;
    modules: number;
    bindings: number;
    architectureUrl: string;
    focusUrl: string;
    dryRun: boolean;
  }[] = [];

  if (args.values.facts) {
    const factsPath = path.resolve(args.values.facts);
    if (!fs.existsSync(factsPath)) {
      console.error(`error: facts file not found: ${args.values.facts}`);
      return 3;
    }
    const facts = JSON.parse(fs.readFileSync(factsPath, "utf8")) as AtlasFacts;
    const invalid = validateAtlasFacts(facts);
    if (invalid) {
      console.error(`error: ${invalid}`);
      return 3;
    }
    const targets = resolveServiceTargets(config, baseDir, { serviceId: args.values.service });
    const serviceId = targets[0].id;
    if (!dryRun) {
      await client.publishServiceSnapshot(serviceId, {
        version,
        language: args.values.language ?? facts.language,
        facts,
      });
    }
    const links = buildAtlasDeepLinks(atlasUrl, serviceId, workspace);
    published.push({
      serviceId,
      version,
      language: args.values.language ?? facts.language,
      modules: facts.modules.length,
      bindings: facts.resourceBindings?.length ?? 0,
      architectureUrl: links.architectureUrl,
      focusUrl: links.focusUrl,
      dryRun,
    });
  } else {
    const targets = resolveServiceTargets(config, baseDir, {
      root: args.values.root,
      serviceId: args.values.service,
      language: args.values.language,
      includeTypes: args.flags.has("no-types") ? false : undefined,
      scanBindings: args.flags.has("no-bindings") ? false : undefined,
      workspaceConfig: args.values["workspace-config"],
    });

    const analyzersDir = args.values["analyzers-dir"] ?? config.analyzersDir;
    const downloadPacks = args.flags.has("download-packs") || config.downloadPacks === true;
    const release = args.values.release ?? config.release;
    const cacheDir = args.values["cache-dir"] ?? config.cacheDir;

    for (const target of targets) {
      const result = await analyzeService({
        root: target.root,
        language: target.language,
        workspaceConfig: target.workspaceConfig,
        exclude: target.exclude,
        analyzersDirs: analyzersDir ? [analyzersDir] : [],
        downloadPacks,
        release,
        cacheDir,
        includeTypes: target.includeTypes,
        scanBindings: target.scanBindings,
        layerRules: target.layerRules,
        explicitBindings: target.resourceBindings,
      });

      if (!dryRun) {
        await client.publishServiceSnapshot(target.id, {
          version,
          language: result.language,
          facts: result.facts,
        });
      }

      const links = buildAtlasDeepLinks(atlasUrl, target.id, workspace);
      published.push({
        serviceId: target.id,
        version,
        language: result.language,
        modules: result.facts.modules.length,
        bindings: result.facts.resourceBindings?.length ?? 0,
        architectureUrl: links.architectureUrl,
        focusUrl: links.focusUrl,
        dryRun,
      });
    }
  }

  let releaseSnapshot: unknown;
  if (args.flags.has("snapshot-release") && !dryRun) {
    releaseSnapshot = await client.createReleaseSnapshot(version);
  }

  if (asJson) {
    console.log(JSON.stringify({ published, ...(releaseSnapshot ? { releaseSnapshot } : {}) }, null, 2));
  } else {
    for (const item of published) {
      const prefix = item.dryRun ? "[dry-run] " : "";
      console.log(
        `${prefix}published ${item.serviceId} (${item.language ?? "unknown"}, ${item.version}): ` +
        `${item.modules} modules, ${item.bindings} bindings`,
      );
      console.log(`  architecture: ${item.architectureUrl}`);
      console.log(`  focus:        ${item.focusUrl}`);
    }
    if (releaseSnapshot) {
      console.log(`recorded release topology snapshot: ${version}`);
    }
  }
  return 0;
}

async function runSnapshot(args: ParsedArgs): Promise<number> {
  const { config } = loadAtlasConfig(args.values.config);
  const atlasUrl = args.values["atlas-url"] ?? process.env.NOMOS_ATLAS_URL ?? config.atlasUrl;
  const workspace = args.values.workspace ?? process.env.NOMOS_ATLAS_WORKSPACE ?? config.workspace;
  const token = args.values.token ?? process.env.NOMOS_ATLAS_TOKEN ?? config.token;
  const label = args.values.label ?? args.values.version;

  if (!atlasUrl || !label) {
    console.error("error: --atlas-url and --label are required");
    return 2;
  }

  const client = new AtlasClient({ baseUrl: atlasUrl, workspace, token });
  const result = await client.createReleaseSnapshot(label);
  if (args.flags.has("json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`recorded release topology snapshot: ${label}`);
  }
  return 0;
}

function runValidate(args: ParsedArgs): number {
  const file = args.positional[0] ?? args.values.facts;
  if (!file) {
    console.error("error: validate requires a path to facts.json");
    return 2;
  }
  const resolved = path.resolve(file);
  if (!fs.existsSync(resolved)) {
    console.error(`error: file not found: ${file}`);
    return 3;
  }
  const doc = JSON.parse(fs.readFileSync(resolved, "utf8")) as unknown;
  const invalid = validateAtlasFacts(doc);
  if (invalid) {
    console.error(`invalid: ${invalid}`);
    return 1;
  }
  console.log(`valid: ${file} matches nomos-facts.schema.json (1.0.0)`);
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed || parsed.flags.has("help") || !parsed.command) {
    console.log(USAGE);
    return parsed?.flags.has("help") ? 0 : 2;
  }

  try {
    switch (parsed.command) {
      case "export":
        return await runExport(parsed);
      case "publish":
        return await runPublish(parsed);
      case "snapshot":
        return await runSnapshot(parsed);
      case "validate":
        return runValidate(parsed);
      default:
        console.error(`error: unknown command "${parsed.command}"\n\n${USAGE}`);
        return 2;
    }
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
