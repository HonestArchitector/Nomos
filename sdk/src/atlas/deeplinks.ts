export interface ServiceArchitectureLinkOptions {
  workspace?: string;
  serviceId: string;
  moduleId?: string;
}

export interface FocusLinkOptions {
  workspace?: string;
  targetId: string;
}

export interface AtlasDeepLinks {
  architectureUrl: string;
  focusUrl: string;
  moduleUrl: (moduleId: string) => string;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

/**
 * Generates a deep-link URL into a service's internal architecture drill-down
 * (optionally highlighting a specific module):
 * `?workspace=<ws>&service=<id>&view=architecture[&module=<moduleId>]`
 */
export function buildServiceArchitectureUrl(
  baseUrl: string,
  options: ServiceArchitectureLinkOptions,
): string {
  const params = new URLSearchParams();
  if (options.workspace) params.set("workspace", options.workspace);
  params.set("service", options.serviceId);
  params.set("view", "architecture");
  if (options.moduleId) params.set("module", options.moduleId);
  return `${normalizeBaseUrl(baseUrl)}/?${params.toString()}`;
}

/**
 * Generates a deep-link URL to focus the system map on a service or resource subsystem:
 * `?workspace=<ws>&focus=<id>`
 */
export function buildFocusUrl(
  baseUrl: string,
  options: FocusLinkOptions,
): string {
  const params = new URLSearchParams();
  if (options.workspace) params.set("workspace", options.workspace);
  params.set("focus", options.targetId);
  return `${normalizeBaseUrl(baseUrl)}/?${params.toString()}`;
}

/** Convenience helper returning both architecture drill-down and subsystem focus deep-links. */
export function buildAtlasDeepLinks(
  baseUrl: string,
  serviceId: string,
  workspace?: string,
): AtlasDeepLinks {
  return {
    architectureUrl: buildServiceArchitectureUrl(baseUrl, { workspace, serviceId }),
    focusUrl: buildFocusUrl(baseUrl, { workspace, targetId: serviceId }),
    moduleUrl: (moduleId: string) =>
      buildServiceArchitectureUrl(baseUrl, { workspace, serviceId, moduleId }),
  };
}
