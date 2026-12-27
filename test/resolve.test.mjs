import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildTargetUrl,
  isSubpathOrSame,
  matchHubServer,
  matchWorkspaceOverride,
  normalizeOrigin,
  normalizePath,
  parentPaths,
  parseConfig,
  parseDotEnvPort,
} from "../mods/forge-companion/resolve.js";

test("normalizes POSIX, Windows, and WSL UNC paths consistently", () => {
  assert.equal(normalizePath("/home/user/project/"), "/home/user/project");
  assert.equal(normalizePath("C:\\Users\\Dev\\Project\\"), "c:/Users/Dev/Project");
  assert.equal(normalizePath("\\\\wsl$\\Ubuntu\\home\\user\\project\\"), "/home/user/project");
  assert.equal(normalizePath("\\\\wsl.localhost\\Ubuntu\\home\\user\\project"), "/home/user/project");
  assert.equal(normalizePath("/"), "/");
  assert.equal(normalizePath("C:\\"), "c:/");
});

test("matches hub servers by longest canonical workspaceRoot prefix", () => {
  const servers = [
    { id: "root", name: "Root", url: "http://127.0.0.1:4310/", workspaceRoot: "/home/dev/repo" },
    { id: "sub", name: "Nested", url: "http://127.0.0.1:8081/", workspaceRoot: "/home/dev/repo/app" },
    { id: "unknown", name: "Offline", url: "http://127.0.0.1:8082/", workspaceRoot: null },
  ];
  assert.equal(matchHubServer("/home/dev/repo/app/src", servers)?.origin, "http://127.0.0.1:8081");
  assert.equal(matchHubServer("\\\\wsl$\\Ubuntu\\home\\dev\\repo\\app", servers)?.id, "sub");
  assert.equal(matchHubServer("/home/dev/repo/docs", servers)?.origin, "http://127.0.0.1:4310");
  assert.equal(matchHubServer("/home/dev/other", servers), null);
  assert.equal(isSubpathOrSame("/home/dev/repo2", "/home/dev/repo"), false);
});

test("parses ZD_AI_FORGE_PORT from .env files and walks ancestors", () => {
  const env = [
    "# comment",
    "OTHER=1",
    'export ZD_AI_FORGE_PORT="8081" # inline comment',
  ].join("\n");
  assert.equal(parseDotEnvPort(env), 8081);
  assert.equal(parseDotEnvPort("ZD_AI_FORGE_PORT=80"), null);
  assert.deepEqual(parentPaths("/home/dev/project/app", 3), ["/home/dev/project/app", "/home/dev/project", "/home/dev"]);
  assert.deepEqual(parentPaths("C:\\work\\proj", 5), ["c:/work/proj", "c:/work", "c:/"]);
});

test("opens the workspace's default ChunkPlan as an exact, encoded comparison, never a resume", () => {
  const origin = "http://127.0.0.1:8081";
  const target = (catalog) => buildTargetUrl(origin, { view: "chunk-plan", window: "review", hideSidebar: true, catalog });
  const defaultPlanPath = "plans/Équipe/05-It's (A&B) #1/ChunkPlan.md";
  const catalog = { status: "available", stale: false, defaultPlanPath };
  const url = new URL(target(catalog));
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    comparison: "chunk-plan", planPath: defaultPlanPath, window: "review", sidebar: "hidden",
  });
  assert.doesNotMatch(url.search, /['()]/);
  assert.equal(target({ ...catalog, stale: true }), null);
  assert.equal(target({ ...catalog, defaultPlanPath: null }), null);
  assert.equal(target({ status: "none" }), null);
  assert.equal(target(null), null);
});

test("parses personal config, workspace overrides, and target remote-window URLs", () => {
  const cfg = parseConfig(
    JSON.stringify({
      hubUrl: "http://127.0.0.1:4310/",
      window: "herdr",
      browser: "edge",
      appMode: true,
      autoFollow: false,
      workspaces: { "/home/dev/custom": "http://127.0.0.1:4320" },
    }),
  );
  assert.equal(cfg.hubUrl, "http://127.0.0.1:4310");
  assert.equal(cfg.window, "herdr");
  assert.equal(cfg.browser, "edge");
  assert.equal(cfg.autoFollow, false);
  assert.equal(matchWorkspaceOverride("/home/dev/custom/sub", cfg.workspaces)?.origin, "http://127.0.0.1:4320");
  assert.equal(normalizeOrigin("http://example.com:4310"), null);

  assert.equal(buildTargetUrl("http://127.0.0.1:8081/"), "http://127.0.0.1:8081/?window=herdr&resume=1");
  assert.equal(
    buildTargetUrl("http://127.0.0.1:8081", { view: "issue", window: "herdr" }),
    "http://127.0.0.1:8081/?view=issue&window=herdr",
  );
  assert.equal(
    buildTargetUrl("http://127.0.0.1:8081", { view: "changes", window: "herdr" }),
    "http://127.0.0.1:8081/?window=herdr",
  );
  assert.equal(
    buildTargetUrl("http://127.0.0.1:8081", { view: "resume", window: "herdr", hideSidebar: true }),
    "http://127.0.0.1:8081/?window=herdr&sidebar=hidden&resume=1",
  );
});
