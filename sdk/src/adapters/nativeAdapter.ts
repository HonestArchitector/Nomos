import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NomosFacts } from "../domain/nomosFacts.ts";
import type {
  AdapterFailure,
  AdapterOptions,
  AdapterResult,
  AdapterRun,
  LanguageAdapter,
  SkippedLanguage,
} from "./types.ts";

export interface KnownPack {
  name: string;
  analyzers: { language: string; files: string[] }[];
}

export interface RuntimeRequirement {
  name: string;
  environment?: string[];
  home?: string;
  path?: string[];
  check?: string[];
}

export interface BundledAnalyzer {
  language: string;
  command: string[];
  files: string[];
  folder: string;
  runtime?: RuntimeRequirement;
  cwd?: string;
  env?: Record<string, string>;
  timeoutSeconds?: number;
}

const DEFAULT_IGNORED_DIRS = new Set([
  ".git", ".hg", ".svn", ".nomos", "node_modules", "dist", "out", "build", "target",
  "bin", "obj", "vendor", ".venv", "venv", "__pycache__", ".idea", ".vscode", "packages",
]);

const DEFAULT_REPO = "HonestArchitector/Nomos";

function resolvePackageRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(here, "../.."), path.resolve(here, "../../..")];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "packs.json"))) return dir;
  }
  return path.resolve(here, "../..");
}

export function loadKnownPacks(): KnownPack[] {
  const file = path.join(resolvePackageRoot(), "packs.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as KnownPack[]) : [];
}

export function defaultCacheDir(): string {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "nomos", "packs");
  }
  const base = process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache");
  return path.join(base, "nomos", "packs");
}

export function currentTarget(platform: string = process.platform, arch: string = process.arch): string {
  if (platform === "linux" && arch === "x64" && fs.existsSync("/etc/alpine-release")) return "alpine-x64";
  return `${platform}-${arch}`;
}

export function globToRegExp(pattern: string): RegExp {
  const norm = pattern.replaceAll("\\", "/");
  let re = "^";
  for (let i = 0; i < norm.length; i++) {
    const ch = norm[i];
    if (ch === "*" && norm[i + 1] === "*") {
      if (norm[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (ch === "*") {
      re += "[^/]*";
    } else if (ch === "?") {
      re += "[^/]";
    } else if (".+^${}()|[]\\".includes(ch)) {
      re += "\\" + ch;
    } else {
      re += ch;
    }
  }
  return new RegExp(re + "$");
}

export function walkProjectFiles(root: string, extraExclude: string[] = []): string[] {
  const excludeRes = extraExclude.map(globToRegExp);
  const files: string[] = [];
  const visit = (dir: string, rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
        const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (excludeRes.some((r) => r.test(nextRel) || r.test(`${nextRel}/`))) continue;
        visit(path.join(dir, entry.name), nextRel);
      } else if (entry.isFile()) {
        const fileRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (excludeRes.some((r) => r.test(fileRel))) continue;
        files.push(fileRel);
      }
    }
  };
  visit(root, "");
  return files;
}

export function hasMatchingFiles(files: readonly string[], patterns: readonly string[]): boolean {
  const regexes = patterns.map(globToRegExp);
  return files.some((f) => regexes.some((r) => r.test(f)));
}

function extractZip(archivePath: string, targetDir: string): void {
  fs.mkdirSync(targetDir, { recursive: true });
  const commands: [string, string[]][] = process.platform === "win32"
    ? [
        ["tar", ["-xf", archivePath, "-C", targetDir]],
        ["powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${archivePath.replaceAll("'", "''")}' -DestinationPath '${targetDir.replaceAll("'", "''")}' -Force`]],
      ]
    : [
        ["unzip", ["-oq", archivePath, "-d", targetDir]],
        ["tar", ["-xf", archivePath, "-C", targetDir]],
      ];
  let lastError = "no extractor succeeded";
  for (const [cmd, args] of commands) {
    const res = spawnSync(cmd, args, { encoding: "utf8" });
    if (!res.error && res.status === 0) return;
    lastError = res.error?.message ?? (res.stderr || `exit code ${res.status}`);
  }
  throw new Error(`failed to extract ${archivePath}: ${lastError}`);
}

function readPackManifest(packRoot: string): BundledAnalyzer[] {
  const pkgPath = path.join(packRoot, "package.json");
  if (!fs.existsSync(pkgPath)) return [];
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      nomos?: { analyzers?: Omit<BundledAnalyzer, "folder">[] };
    };
    const entries = pkg.nomos?.analyzers;
    if (!Array.isArray(entries)) return [];
    const folder = path.join(packRoot, "bundle");
    return entries.map((a) => ({ ...a, folder }));
  } catch {
    return [];
  }
}

function readAnalyzersJson(filePath: string, folder: string): BundledAnalyzer[] {
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as
      | Omit<BundledAnalyzer, "folder">[]
      | { analyzers?: Omit<BundledAnalyzer, "folder">[] };
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.analyzers) ? raw.analyzers : [];
    return list.map((a) => ({ ...a, folder }));
  } catch {
    return [];
  }
}

export function loadAnalyzersFromDir(dir: string): BundledAnalyzer[] {
  if (!dir || !fs.existsSync(dir)) return [];
  const result: BundledAnalyzer[] = [];
  const seen = new Set<string>();
  const add = (entry: BundledAnalyzer) => {
    if (seen.has(entry.language)) return;
    seen.add(entry.language);
    result.push(entry);
  };

  for (const a of readAnalyzersJson(path.join(dir, "analyzers.json"), dir)) add(a);

  for (const a of readPackManifest(dir)) add(a);
  for (const a of readPackManifest(path.join(dir, "extension"))) add(a);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const a of readPackManifest(full)) add(a);
      for (const a of readPackManifest(path.join(full, "extension"))) add(a);
      for (const a of readAnalyzersJson(path.join(full, "analyzers.json"), full)) add(a);
    } else if (entry.isFile() && entry.name.endsWith(".vsix")) {
      const unpacked = path.join(defaultCacheDir(), "unpacked", path.basename(entry.name, ".vsix"));
      if (!fs.existsSync(path.join(unpacked, "extension", "package.json"))) {
        try {
          extractZip(full, unpacked);
        } catch {
          continue;
        }
      }
      for (const a of readPackManifest(path.join(unpacked, "extension"))) add(a);
    }
  }
  return result;
}

async function downloadPack(
  packName: string,
  cacheDir: string,
  release: string = "latest",
): Promise<BundledAnalyzer[]> {
  const target = currentTarget();
  const repo = process.env.NOMOS_RELEASES_REPO ?? DEFAULT_REPO;
  const apiUrl = release === "latest"
    ? `https://api.github.com/repos/${repo}/releases/latest`
    : `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(release)}`;

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "nomos-sdk",
  };
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(apiUrl, { headers });
  if (!res.ok) throw new Error(`GitHub release lookup failed (${res.status}) for ${packName}`);
  const data = (await res.json()) as { tag_name?: string; assets?: { name: string; browser_download_url: string }[] };
  const assets = data.assets ?? [];
  const asset =
    assets.find((a) => a.name.startsWith(`${packName}-${target}-`) && a.name.endsWith(".vsix")) ??
    assets.find((a) => a.name.startsWith(`${packName}-`) && a.name.endsWith(".vsix") && !a.name.includes("win32") && !a.name.includes("linux") && !a.name.includes("darwin") && !a.name.includes("alpine"));

  if (!asset) throw new Error(`no release asset found for ${packName} (${target})`);

  const tag = data.tag_name ?? release;
  const unpackDir = path.join(cacheDir, tag, path.basename(asset.name, ".vsix"));
  const extDir = path.join(unpackDir, "extension");
  if (!fs.existsSync(path.join(extDir, "package.json"))) {
    fs.mkdirSync(unpackDir, { recursive: true });
    const vsixPath = path.join(unpackDir, asset.name);
    const dl = await fetch(asset.browser_download_url, { headers });
    if (!dl.ok) throw new Error(`download failed (${dl.status}) for ${asset.name}`);
    fs.writeFileSync(vsixPath, Buffer.from(await dl.arrayBuffer()));
    extractZip(vsixPath, unpackDir);
    fs.rmSync(vsixPath, { force: true });
  }
  return readPackManifest(extDir);
}

function resolveRuntime(req?: RuntimeRequirement, folder?: string): string {
  if (!req) return "dotnet";
  for (const envName of req.environment ?? []) {
    const base = process.env[envName];
    if (base && req.home) {
      const candidate = path.join(base, req.home);
      if (fs.existsSync(candidate) || fs.existsSync(`${candidate}.exe`)) return candidate;
    }
  }
  const candidates = req.path?.length ? req.path : req.name.toLowerCase().includes(".net") ? ["dotnet"] : [];
  for (const bin of candidates) {
    const checkArgs = (req.check ?? ["--version"]).map((p) => (folder ? p.replaceAll("${bundle}", folder) : p));
    const probe = spawnSync(bin, checkArgs, { encoding: "utf8" });
    if (!probe.error && probe.status === 0) return bin;
  }
  return candidates[0] ?? "dotnet";
}

function resolveCommand(entry: BundledAnalyzer): string[] {
  const runtimeBin = entry.command.some((p) => p.includes("${runtime}"))
    ? resolveRuntime(entry.runtime, entry.folder)
    : "";
  return entry.command.map((part, idx) => {
    let resolved = part
      .replaceAll("${bundle}", entry.folder)
      .replaceAll("${node}", process.execPath)
      .replaceAll("${runtime}", runtimeBin);
    if (idx === 0 && (resolved.startsWith("./") || resolved.startsWith("../"))) {
      const candidate = path.resolve(entry.folder, resolved);
      if (fs.existsSync(candidate)) resolved = candidate;
    }
    return resolved;
  });
}

function readWorkspaceAnalyzers(configPath: string): BundledAnalyzer[] {
  if (!fs.existsSync(configPath)) return [];
  const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as {
    analyzers?: { language: string; command: string[]; cwd?: string; env?: Record<string, string>; timeoutSeconds?: number }[];
  };
  if (!Array.isArray(raw.analyzers)) return [];
  const folder = path.dirname(path.resolve(configPath));
  return raw.analyzers.map((a) => ({
    language: a.language,
    command: a.command,
    files: [],
    folder,
    cwd: a.cwd,
    env: a.env,
    timeoutSeconds: a.timeoutSeconds,
  }));
}

/**
 * Runs Nomos native language analyzers (Go, C#, TS/JS, Python, Java, Kotlin, Ruby)
 * in headless facts-only mode (no SARIF, no Score).
 */
export class NativeNomosAdapter implements LanguageAdapter {
  readonly name = "nomos-native";

  async analyze(options: AdapterOptions): Promise<AdapterResult> {
    const resolvedRoot = path.resolve(options.root);
    const runs: AdapterRun[] = [];
    const skipped: SkippedLanguage[] = [];
    const failures: AdapterFailure[] = [];

    if (!fs.existsSync(resolvedRoot)) {
      return { runs, skipped, failures: [{ language: options.language ?? "*", message: `root folder not found: ${options.root}` }] };
    }

    const candidates = await this.resolveAnalyzers(resolvedRoot, options, skipped);

    for (const entry of candidates) {
      if (options.language && entry.language !== options.language) continue;
      const command = resolveCommand(entry);
      const cwd = entry.cwd ? path.resolve(entry.folder, entry.cwd) : resolvedRoot;
      const args = [
        ...command.slice(1),
        "analyze",
        "--root",
        resolvedRoot,
        ...(options.workspaceConfig && fs.existsSync(options.workspaceConfig)
          ? ["--config", path.resolve(options.workspaceConfig)]
          : []),
      ];

      const result = spawnSync(command[0], args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 1024 * 1024 * 1024,
        env: { ...process.env, ...entry.env },
        timeout: (entry.timeoutSeconds ?? options.timeoutSeconds ?? 300) * 1000,
      });

      if (result.error || (result.status !== 0 && result.status !== 4)) {
        const firstErr = (result.stderr ?? "").trim().split("\n")[0];
        failures.push({
          language: entry.language,
          message: result.error?.message ?? `exit code ${result.status}${firstErr ? `: ${firstErr}` : ""}`,
        });
        continue;
      }

      try {
        const facts = JSON.parse(result.stdout) as NomosFacts;
        runs.push({ language: entry.language, facts, partial: result.status === 4 });
      } catch (err) {
        failures.push({
          language: entry.language,
          message: `invalid facts JSON: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    return { runs, skipped, failures };
  }

  private async resolveAnalyzers(
    resolvedRoot: string,
    options: AdapterOptions,
    skipped: SkippedLanguage[],
  ): Promise<BundledAnalyzer[]> {
    // 1. Explicit analyzers[] inside nomos.json
    const wsConfig = options.workspaceConfig ?? path.join(resolvedRoot, "nomos.json");
    if (fs.existsSync(wsConfig)) {
      const explicit = readWorkspaceAnalyzers(wsConfig);
      if (explicit.length > 0) return explicit;
    }

    // 2. Auto-discover files and match against known packs
    const projectFiles = walkProjectFiles(resolvedRoot, options.exclude ?? []);
    const packs = loadKnownPacks();
    const matchedPacks = packs.filter((pack) =>
      pack.analyzers.some(
        (a) =>
          (!options.language || a.language === options.language) &&
          hasMatchingFiles(projectFiles, a.files),
      ),
    );

    if (matchedPacks.length === 0) return [];

    // 3. Search local directories for installed packs/bundles
    const pkgRoot = resolvePackageRoot();
    const cacheDir = options.cacheDir ?? defaultCacheDir();
    const searchDirs = [
      ...(options.analyzersDirs ?? []),
      path.resolve(pkgRoot, "../extension/bundle"),
      path.resolve(pkgRoot, "../extension/dist"),
      cacheDir,
    ];

    const available = new Map<string, BundledAnalyzer>();
    for (const dir of searchDirs) {
      for (const a of loadAnalyzersFromDir(dir)) {
        if (!available.has(a.language)) available.set(a.language, a);
      }
    }

    const selected: BundledAnalyzer[] = [];
    for (const pack of matchedPacks) {
      const neededLanguages = pack.analyzers
        .filter((a) => (!options.language || a.language === options.language) && hasMatchingFiles(projectFiles, a.files))
        .map((a) => a.language);

      const missing = neededLanguages.filter((lang) => !available.has(lang));
      if (missing.length > 0 && options.downloadPacks) {
        try {
          const downloaded = await downloadPack(pack.name, cacheDir, options.release);
          for (const a of downloaded) available.set(a.language, a);
        } catch (err) {
          for (const lang of missing) {
            skipped.push({
              language: lang,
              reason: `pack download failed: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        }
      }

      for (const lang of neededLanguages) {
        const entry = available.get(lang);
        if (entry) {
          selected.push(entry);
        } else if (!skipped.some((s) => s.language === lang)) {
          skipped.push({
            language: lang,
            reason: `analyzer pack "${pack.name}" not found locally (pass --analyzers-dir or --download-packs)`,
          });
        }
      }
    }

    return selected;
  }
}
