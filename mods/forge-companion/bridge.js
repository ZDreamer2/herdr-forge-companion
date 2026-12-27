// Forge HTTP bridge and workspace resolution (Hub first, .env fallback across local & remote machines).

import { appHome, readTextFile } from "herdr";
import {
  matchHubServer,
  matchWorkspaceOverride,
  normalizeOrigin,
  parentPaths,
  parseConfig,
  parseDotEnvPort,
} from "./resolve.js";

const CONFIG_TTL_MS = 5_000;
const HUB_TTL_MS = 15_000;
const ENV_TTL_MS = 15_000;

let cachedConfig = null;
let cachedConfigAt = 0;
let cachedHub = { url: null, servers: null, at: 0 };
const envCache = new Map();

function configPath() {
  const base = String(appHome() ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return `${base}/forge-companion.json`;
}

export async function loadConfig(force = false) {
  const now = Date.now();
  if (!force && cachedConfig && now - cachedConfigAt < CONFIG_TTL_MS) return cachedConfig;
  const text = await readTextFile(configPath()).catch(() => null);
  cachedConfig = parseConfig(text);
  cachedConfigAt = now;
  return cachedConfig;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) return { ok: false, status: response.status, data: null };
  const data = await response.json().catch(() => null);
  return { ok: true, status: response.status, data };
}

export async function fetchHubServers(hubUrl, force = false) {
  const origin = normalizeOrigin(hubUrl);
  if (!origin) return null;
  const now = Date.now();
  if (!force && cachedHub.url === origin && cachedHub.servers && now - cachedHub.at < HUB_TTL_MS) {
    return cachedHub.servers;
  }
  // Prefer /api/server-hub/servers (hosted hub), falling back to /api/server-hub/selection.
  let servers = null;
  const hosted = await fetchJson(`${origin}/api/server-hub/servers`).catch(() => null);
  if (hosted?.ok && Array.isArray(hosted.data?.servers)) {
    servers = hosted.data.servers;
  } else {
    const selected = await fetchJson(`${origin}/api/server-hub/selection`).catch(() => null);
    if (selected?.ok && Array.isArray(selected.data?.servers)) {
      servers = selected.data.servers;
    }
  }
  if (servers) {
    cachedHub = { url: origin, servers, at: now };
  }
  return servers;
}

async function resolveFromDotEnv(folder, machine, force = false) {
  if (!folder) return null;
  const cacheKey = `${machine ?? "local"}::${folder}`;
  const now = Date.now();
  const hit = envCache.get(cacheKey);
  if (!force && hit && now - hit.at < ENV_TTL_MS) return hit.value;

  const opts = machine ? { on: machine } : undefined;
  let found = null;
  for (const dir of parentPaths(folder, 8)) {
    const envPath = dir === "/" ? "/.env" : `${dir}/.env`;
    const text = await readTextFile(envPath, opts).catch(() => null);
    const port = parseDotEnvPort(text);
    if (!port) continue;
    const origin = `http://127.0.0.1:${port}`;
    const identity = await fetchJson(`${origin}/api/workspace`).catch(() => null);
    if (identity?.ok && identity.data?.workspace?.root) {
      found = {
        origin,
        name: identity.data.workspace.name || origin,
        workspaceRoot: identity.data.workspace.root,
      };
      break;
    }
  }
  envCache.set(cacheKey, { value: found, at: now });
  return found;
}

export async function resolveSpaceServer(space, config, { force = false } = {}) {
  if (!space?.folder) return null;
  const controlFallback = config.hubUrl || null;

  // 1. Explicit workspace overrides in forge-companion.json
  const override = matchWorkspaceOverride(space.folder, config.workspaces);
  if (override) {
    return {
      origin: override.origin,
      name: space.name || override.origin,
      workspaceRoot: override.workspaceRoot,
      controlOrigin: controlFallback || override.origin,
    };
  }

  // 2. Forge Hub lookup (matches canonical workspaceRoot across all registered servers)
  if (config.hubUrl) {
    let servers = await fetchHubServers(config.hubUrl, force);
    let match = matchHubServer(space.folder, servers);
    if (!match && !force) {
      servers = await fetchHubServers(config.hubUrl, true);
      match = matchHubServer(space.folder, servers);
    }
    if (match) {
      return {
        origin: match.origin,
        name: match.name,
        workspaceRoot: match.workspaceRoot,
        controlOrigin: config.hubUrl,
      };
    }
  }

  // 3. Fallback: .env ZD_AI_FORGE_PORT lookup on the space's owning machine
  const fromEnv = await resolveFromDotEnv(space.folder, space.machine ?? null, force);
  if (fromEnv) {
    return {
      origin: fromEnv.origin,
      name: fromEnv.name,
      workspaceRoot: fromEnv.workspaceRoot,
      controlOrigin: controlFallback || fromEnv.origin,
    };
  }

  return null;
}

export async function fetchChunkPlans(origin) {
  const base = normalizeOrigin(origin);
  if (!base) return null;
  const result = await fetchJson(`${base}/api/issues/current/chunk-plans`).catch(() => null);
  return result?.ok ? result.data : null;
}

export async function navigateRemoteWindow(controlOrigin, { window: windowId, url }) {
  const origin = normalizeOrigin(controlOrigin);
  if (!origin) return { ok: false, delivered: false };
  try {
    const response = await fetch(`${origin}/api/remote-window/navigate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ window: windowId, url }),
    });
    if (!response.ok) return { ok: false, delivered: false };
    const payload = await response.json().catch(() => null);
    return { ok: true, delivered: payload?.delivered === true };
  } catch {
    return { ok: false, delivered: false };
  }
}
