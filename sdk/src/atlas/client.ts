import {
  validateAtlasFacts,
  type AtlasFacts,
  type AtlasSnapshotEnvelope,
} from "../domain/atlasFacts.ts";

export interface AtlasClientOptions {
  baseUrl: string;
  /** Enterprise multi-tenant workspace ID (sent via `X-Atlas-Workspace`). */
  workspace?: string;
  /** Bearer / API token (sent via `Authorization: Bearer <token>` and `X-Atlas-Token`). */
  token?: string;
  /** Request timeout in milliseconds (default: 30000). */
  timeoutMs?: number;
  /** Custom fetch implementation (useful for testing). */
  fetchFn?: typeof fetch;
}

export interface PublishSnapshotResponse {
  serviceId: string;
  version: string;
}

export interface CreateReleaseSnapshotResponse {
  id?: string;
  label?: string;
  [key: string]: unknown;
}

export class AtlasHttpError extends Error {
  readonly status: number;
  readonly responseBody: string;

  constructor(message: string, status: number, responseBody: string) {
    super(message);
    this.name = "AtlasHttpError";
    this.status = status;
    this.responseBody = responseBody;
  }
}

/**
 * Zero-dependency HTTP client for Nomos Atlas (`NOMOS_SDK_CONTRACT.md`).
 * Supports Enterprise headers (`X-Atlas-Workspace`, `Authorization: Bearer`, `X-Atlas-Token`).
 */
export class AtlasClient {
  private readonly baseUrl: string;
  private readonly workspace?: string;
  private readonly token?: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: AtlasClientOptions) {
    if (!options.baseUrl?.trim()) {
      throw new Error("AtlasClient requires a non-empty baseUrl");
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.workspace = options.workspace?.trim() || undefined;
    this.token = options.token?.trim() || undefined;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (this.workspace) {
      headers["X-Atlas-Workspace"] = this.workspace;
    }
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
      headers["X-Atlas-Token"] = this.token;
    }
    return headers;
  }

  private async postJSON<T>(endpoint: string, payload: unknown): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchFn(url, {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const text = await res.text();
      if (!res.ok) {
        const hint =
          res.status === 401 || res.status === 403
            ? " (check --token / NOMOS_ATLAS_TOKEN and RBAC editor role)"
            : "";
        throw new AtlasHttpError(
          `Atlas POST ${endpoint} failed with HTTP ${res.status}${hint}: ${text.slice(0, 300)}`,
          res.status,
          text,
        );
      }

      return (text ? JSON.parse(text) : {}) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Validates `facts` against `nomos-facts.schema.json` (1.0.0) and uploads
   * the service snapshot to `POST /api/services/{serviceId}/snapshot`.
   */
  async publishServiceSnapshot(
    serviceId: string,
    payload: { version: string; language?: string; facts: AtlasFacts },
  ): Promise<PublishSnapshotResponse> {
    if (!serviceId.trim()) {
      throw new Error("serviceId must not be empty");
    }
    const invalid = validateAtlasFacts(payload.facts);
    if (invalid) {
      throw new Error(`refusing to publish invalid facts: ${invalid}`);
    }

    const envelope: AtlasSnapshotEnvelope = {
      version: payload.version || "latest",
      ...(payload.language ?? payload.facts.language
        ? { language: payload.language ?? payload.facts.language }
        : {}),
      facts: payload.facts,
    };

    const encodedId = encodeURIComponent(serviceId);
    return this.postJSON<PublishSnapshotResponse>(`/api/services/${encodedId}/snapshot`, envelope);
  }

  /**
   * Records a release-level topology snapshot in Nomos Atlas (`POST /api/snapshots`)
   * for Release-to-Release Diff tracking in CI/CD.
   */
  async createReleaseSnapshot(label: string): Promise<CreateReleaseSnapshotResponse> {
    if (!label.trim()) {
      throw new Error("release snapshot label must not be empty");
    }
    return this.postJSON<CreateReleaseSnapshotResponse>("/api/snapshots", { label: label.trim() });
  }
}
