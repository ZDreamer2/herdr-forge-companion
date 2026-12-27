// Pure path, config, Hub matching, .env parsing, and Forge URL helpers (runs under Node and Herdr).

const WINDOW_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const DEFAULT_WINDOW = "herdr";

export function isRemoteWindowId(value) {
  return typeof value === "string" && WINDOW_PATTERN.test(value);
}

export function normalizeOrigin(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\/+$/, "");
  const match = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(trimmed);
  if (!match) return null;
  const port = Number(match[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return `http://127.0.0.1:${port}`;
}

export function parsePort(value) {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 1024 && value <= 65535 ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4,5}$/.test(trimmed)) return null;
  const port = Number(trimmed);
  return port >= 1024 && port <= 65535 ? port : null;
}

export function parseDotEnvPort(text, key = "ZD_AI_FORGE_PORT") {
  if (typeof text !== "string") return null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = stripped.indexOf("=");
    if (eq <= 0) continue;
    const name = stripped.slice(0, eq).trim();
    if (name !== key) continue;
    let value = stripped.slice(eq + 1).trim();
    const quoted = /^(?:"([^"]*)"|'([^']*)')(?:\s+#.*)?$/.exec(value);
    if (quoted) {
      value = (quoted[1] ?? quoted[2] ?? "").trim();
    } else {
      const hash = value.indexOf("#");
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    const port = parsePort(value);
    if (port) return port;
  }
  return null;
}

/** Normalizes POSIX, Windows, and WSL UNC paths so Windows and Linux folders match cleanly. */
export function normalizePath(value) {
  if (typeof value !== "string") return "";
  let path = value.trim().replace(/\\/g, "/");
  if (!path) return "";
  // Strip Windows WSL UNC prefix: //wsl$/Ubuntu/home/... or //wsl.localhost/Ubuntu/home/...
  const wslUnc = /^\/\/(?:wsl\$|wsl\.localhost)\/[^/]+(\/.*)?$/i.exec(path);
  if (wslUnc) path = wslUnc[1] || "/";
  // Collapse duplicate slashes except leading //
  path = path.replace(/\/{2,}/g, "/");
  // Normalize Windows drive letter casing
  if (/^[A-Za-z]:/.test(path)) {
    path = path[0].toLowerCase() + path.slice(1);
    if (path.length === 2) path += "/";
    else if (path.length > 3) path = path.replace(/\/+$/, "");
    return path;
  }
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return path;
}

export function isSubpathOrSame(child, root) {
  if (!child || !root) return false;
  if (child === root) return true;
  if (root === "/" || /^[a-z]:\/$/.test(root)) return child.startsWith(root);
  return child.startsWith(`${root}/`);
}

export function parentPaths(start, maxDepth = 8) {
  const result = [];
  let current = normalizePath(start);
  for (let i = 0; i < maxDepth && current; i++) {
    result.push(current);
    if (current === "/" || /^[a-z]:\/$/.test(current)) break;
    const slash = current.lastIndexOf("/");
    if (slash < 0) break;
    if (slash === 0) current = "/";
    else if (slash === 2 && /^[a-z]:/.test(current)) current = `${current.slice(0, 2)}/`;
    else current = current.slice(0, slash);
  }
  return result;
}

/** Picks the hub server with the longest matching workspaceRoot for `folder`. */
export function matchHubServer(folder, servers) {
  const target = normalizePath(folder);
  if (!target || !Array.isArray(servers)) return null;
  let best = null;
  let bestLen = -1;
  for (const server of servers) {
    if (!server || typeof server !== "object") continue;
    const origin = normalizeOrigin(server.url);
    const root = normalizePath(server.workspaceRoot);
    if (!origin || !root) continue;
    if (!isSubpathOrSame(target, root)) continue;
    if (root.length > bestLen) {
      bestLen = root.length;
      best = {
        id: typeof server.id === "string" ? server.id : origin,
        name: typeof server.name === "string" && server.name.trim() ? server.name : origin,
        origin,
        workspaceRoot: server.workspaceRoot,
      };
    }
  }
  return best;
}

/** Picks the static workspace override with the longest matching path prefix. */
export function matchWorkspaceOverride(folder, workspaces) {
  const target = normalizePath(folder);
  if (!target || !workspaces || typeof workspaces !== "object") return null;
  let best = null;
  let bestLen = -1;
  for (const [rawRoot, rawTarget] of Object.entries(workspaces)) {
    const root = normalizePath(rawRoot);
    const origin = typeof rawTarget === "number" ? `http://127.0.0.1:${rawTarget}` : normalizeOrigin(rawTarget);
    if (!root || !origin) continue;
    if (!isSubpathOrSame(target, root)) continue;
    if (root.length > bestLen) {
      bestLen = root.length;
      best = { origin, workspaceRoot: rawRoot };
    }
  }
  return best;
}

export function defaultConfig() {
  return {
    hubUrl: null,
    window: DEFAULT_WINDOW,
    browser: "auto",
    appMode: true,
    autoFollow: true,
    hideSidebar: false,
    workspaces: {},
  };
}

export function parseConfig(text) {
  const config = defaultConfig();
  if (typeof text !== "string" || !text.trim()) return config;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return config;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return config;
  const hubUrl = normalizeOrigin(parsed.hubUrl);
  if (hubUrl) config.hubUrl = hubUrl;
  else if (parsePort(parsed.hubPort)) config.hubUrl = `http://127.0.0.1:${parsePort(parsed.hubPort)}`;
  if (isRemoteWindowId(parsed.window)) config.window = parsed.window;
  else if (isRemoteWindowId(parsed.channel)) config.window = parsed.channel;
  if (typeof parsed.browser === "string" && parsed.browser.trim()) config.browser = parsed.browser.trim();
  if (typeof parsed.appMode === "boolean") config.appMode = parsed.appMode;
  if (typeof parsed.autoFollow === "boolean") config.autoFollow = parsed.autoFollow;
  if (typeof parsed.hideSidebar === "boolean") config.hideSidebar = parsed.hideSidebar;
  if (parsed.workspaces && typeof parsed.workspaces === "object" && !Array.isArray(parsed.workspaces)) {
    config.workspaces = parsed.workspaces;
  }
  return config;
}

export function buildTargetUrl(origin, { view = "resume", window: windowId = DEFAULT_WINDOW, hideSidebar = false, catalog } = {}) {
  const base = normalizeOrigin(origin);
  const safeWindow = isRemoteWindowId(windowId) ? windowId : DEFAULT_WINDOW;
  if (!base) return null;
  const sidebar = hideSidebar ? "&sidebar=hidden" : "";
  if (view === "issue") return `${base}/?view=issue&window=${safeWindow}${sidebar}`;
  if (view === "chunk-plan") {
    const path = catalog?.defaultPlanPath;
    if (catalog?.status !== "available" || catalog.stale || typeof path !== "string" || !path.endsWith("/ChunkPlan.md")) return null;
    // Keep even shell punctuation out of the app-mode launch argument.
    const encoded = encodeURIComponent(path).replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return `${base}/?comparison=chunk-plan&planPath=${encoded}&window=${safeWindow}${sidebar}`;
  }
  if (view === "changes") return `${base}/?window=${safeWindow}${sidebar}`;
  return `${base}/?window=${safeWindow}${sidebar}&resume=1`;
}
