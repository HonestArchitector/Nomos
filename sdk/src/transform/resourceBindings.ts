import fs from "node:fs";
import path from "node:path";
import type { AtlasResourceBinding } from "../domain/atlasFacts.ts";
import type { NomosFacts, NomosFunctionFact, NomosTypeFact } from "../domain/nomosFacts.ts";

interface PatternRule {
  regex: RegExp;
  operation: "publish" | "consume" | "read" | "write";
  kind: "messaging" | "sql" | "redis";
}

const BINDING_PATTERNS: readonly PatternRule[] = [
  // Kafka / RabbitMQ / NATS messaging (publish / produce)
  { regex: /\b(?:Publish|Produce|ProduceAsync|BasicPublish|SendMessage)\s*\(\s*(?:[^,"'`()]*,\s*){0,2}["'`]([A-Za-z0-9._:/-]{2,80})["'`]/g, operation: "publish", kind: "messaging" },
  { regex: /\bTopic\s*[:=]\s*["'`]([A-Za-z0-9._:/-]{2,80})["'`]/g, operation: "publish", kind: "messaging" },

  // Kafka / RabbitMQ / NATS messaging (consume / subscribe / declare)
  { regex: /\b(?:Consume|Subscribe|BasicConsume|QueueDeclare)\s*\(\s*(?:[^,"'`()]*,\s*){0,1}["'`]([A-Za-z0-9._:/-]{2,80})["'`]/g, operation: "consume", kind: "messaging" },
  { regex: /@(?:KafkaListener|RabbitListener|EventPattern|MessagePattern)\s*\([^)]*?(?:topics|queues)?\s*=?\s*["'`]([A-Za-z0-9._:/-]{2,80})["'`]/g, operation: "consume", kind: "messaging" },

  // SQL tables (read)
  { regex: /\b(?:FROM|JOIN)\s+[`"[]?([a-zA-Z_][a-zA-Z0-9_.]{1,63})[`"\]]?/gi, operation: "read", kind: "sql" },
  // SQL tables (write)
  { regex: /\b(?:INTO|UPDATE)\s+[`"[]?([a-zA-Z_][a-zA-Z0-9_.]{1,63})[`"\]]?/gi, operation: "write", kind: "sql" },
  // ORM table annotations
  { regex: /(?:@Table\s*\(\s*name\s*=\s*|\[Table\s*\(\s*)["'`]([a-zA-Z_][a-zA-Z0-9_.]{1,63})["'`]/g, operation: "read", kind: "sql" },

  // Redis key prefixes (read / write)
  { regex: /\.(?:Get|HGet|HGetAll|MGet|Exists|TTL|LRange|SMembers)\s*\(\s*(?:[^,"'`()]*,\s*)?["'`]([a-zA-Z0-9_-]+:[a-zA-Z0-9_:*-]{1,80})["'`]/g, operation: "read", kind: "redis" },
  { regex: /\.(?:Set|SetEX|SetNX|HSet|Del|Incr|Decr|LPush|RPush|SAdd)\s*\(\s*(?:[^,"'`()]*,\s*)?["'`]([a-zA-Z0-9_-]+:[a-zA-Z0-9_:*-]{1,80})["'`]/g, operation: "write", kind: "redis" },
];

const SQL_STOP_WORDS = new Set([
  "select", "where", "values", "set", "null", "true", "false", "dual", "information_schema",
  "pg_catalog", "lateral", "unnest", "json", "jsonb", "string", "int", "integer", "text",
  "the", "this", "that", "from", "into", "update", "join", "inner", "outer", "left", "right",
  "order", "group", "having", "limit", "offset", "union", "all", "distinct", "as", "on",
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_RE = /^\d+$/;

/** Normalizes Redis key prefixes (`user:123:profile` -> `user:*`), matching Nomos Atlas. */
export function normalizeRedisKeyPrefix(raw: string): string {
  const parts = raw.trim().split(":").filter(Boolean);
  if (parts.length === 0) return raw.trim();
  const out: string[] = [];
  for (const part of parts.slice(0, 2)) {
    const seg = UUID_RE.test(part) || NUMERIC_RE.test(part) ? "*" : part;
    if (seg === "*" && out[out.length - 1] === "*") continue;
    out.push(seg);
  }
  if (parts.length > 2 && out[out.length - 1] !== "*") {
    out.push("*");
  }
  return out.join(":");
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function findEnclosingSymbol(
  filePath: string,
  line: number,
  functions: readonly NomosFunctionFact[],
  types: readonly NomosTypeFact[],
): string | undefined {
  const matchingFn = functions
    .filter((f) => f.location?.file === filePath && f.location.startLine <= line && (!f.location.endLine || f.location.endLine >= line))
    .sort((a, b) => b.location.startLine - a.location.startLine)[0];
  if (matchingFn) return matchingFn.name;

  const matchingType = types
    .filter((t) => t.location?.file === filePath && t.location.startLine <= line && (!t.location.endLine || t.location.endLine >= line))
    .sort((a, b) => b.location.startLine - a.location.startLine)[0];
  return matchingType?.name;
}

function scanSourceText(
  content: string,
  moduleId: string,
  relFile: string,
  functions: readonly NomosFunctionFact[],
  types: readonly NomosTypeFact[],
): AtlasResourceBinding[] {
  const bindings: AtlasResourceBinding[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const trimmed = lineText.trim();
    // Skip pure single-line comments to reduce noise.
    if (trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
      continue;
    }

    const lineNumber = i + 1;
    for (const rule of BINDING_PATTERNS) {
      rule.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.regex.exec(lineText)) !== null) {
        let name = match[1]?.trim();
        if (!name) continue;

        if (rule.kind === "sql") {
          const base = name.includes(".") ? name.split(".").pop() ?? name : name;
          if (SQL_STOP_WORDS.has(base.toLowerCase())) continue;
          if (base.length < 2) continue;
          name = base;
        } else if (rule.kind === "redis") {
          name = normalizeRedisKeyPrefix(name);
        }

        const symbol = findEnclosingSymbol(relFile, lineNumber, functions, types);
        bindings.push({
          resourceName: name,
          moduleId,
          filePath: `${relFile}:${lineNumber}`,
          ...(symbol ? { symbol } : {}),
          operation: rule.operation,
        });
      }
    }
  }

  return bindings;
}

export interface ExtractBindingsOptions {
  root?: string;
  explicitBindings?: readonly AtlasResourceBinding[];
  scanSourceFiles?: boolean;
}

/**
 * Extracts infrastructure resource bindings (`resourceBindings`) using a 2-tier approach:
 * 1. Explicit bindings from `nomos.atlas.json` (always preserved).
 * 2. Static source scan over analyzed module files (Kafka/RabbitMQ/SQL/Redis),
 *    enriched with enclosing function/type symbols from `NomosFacts`.
 */
export function extractResourceBindings(
  rawFacts: NomosFacts,
  options: ExtractBindingsOptions = {},
): AtlasResourceBinding[] {
  const collected: AtlasResourceBinding[] = [];

  if (options.explicitBindings) {
    for (const b of options.explicitBindings) {
      if (b.resourceName && b.moduleId) {
        collected.push({ ...b });
      }
    }
  }

  if (options.scanSourceFiles !== false && options.root) {
    const resolvedRoot = path.resolve(options.root);
    for (const mod of rawFacts.modules) {
      for (const relFile of mod.files) {
        const normalizedFile = relFile.replaceAll("\\", "/");
        const absFile = path.join(resolvedRoot, normalizedFile);
        if (!fs.existsSync(absFile)) continue;
        let content: string;
        try {
          const stat = fs.statSync(absFile);
          if (!stat.isFile() || stat.size > 1024 * 1024) continue;
          content = fs.readFileSync(absFile, "utf8");
        } catch {
          continue;
        }
        collected.push(
          ...scanSourceText(content, mod.id, normalizedFile, rawFacts.functions, rawFacts.types),
        );
      }
    }
  }

  // Deduplicate and sort deterministically in Ordinal order.
  const seen = new Set<string>();
  const unique: AtlasResourceBinding[] = [];
  for (const b of collected) {
    const key = [
      b.resourceId ?? "",
      b.resourceName,
      b.moduleId,
      b.filePath ?? "",
      b.symbol ?? "",
      b.operation ?? "",
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(b);
  }

  unique.sort(
    (a, b) =>
      compareStrings(a.resourceName, b.resourceName) ||
      compareStrings(a.moduleId, b.moduleId) ||
      compareStrings(a.filePath ?? "", b.filePath ?? "") ||
      compareStrings(a.operation ?? "", b.operation ?? ""),
  );

  return unique;
}
