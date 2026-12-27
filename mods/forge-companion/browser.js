// OS browser launcher (--app dedicated window) and foreground focus helper.

import { exec } from "herdr";

const SAFE_URL = /^http:\/\/127\.0\.0\.1:\d{1,5}\/(?:[A-Za-z0-9?&=_.-]|%[0-9a-fA-F]{2})*$/;

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function windowsLaunchScript(url, browserPref) {
  const pref = String(browserPref || "auto").toLowerCase();
  const explicit = pref !== "auto" && pref !== "edge" && pref !== "chrome" && pref !== "yandex" ? browserPref : "";
  const candidates =
    pref === "edge"
      ? ["edge"]
      : pref === "chrome"
        ? ["chrome"]
        : pref === "yandex"
          ? ["yandex"]
          : ["edge", "chrome", "yandex"];

  const lookupLines = [];
  if (explicit) {
    lookupLines.push(`if (Test-Path -LiteralPath ${psQuote(explicit)}) { $exe = ${psQuote(explicit)} }`);
  }
  for (const kind of candidates) {
    if (kind === "edge") {
      lookupLines.push(
        `if (-not $exe) { foreach ($p in @("$env:ProgramFiles (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe")) { if (Test-Path -LiteralPath $p) { $exe = $p; break } } }`,
      );
    } else if (kind === "chrome") {
      lookupLines.push(
        `if (-not $exe) { foreach ($p in @("$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe", "$env:ProgramFiles (x86)\\Google\\Chrome\\Application\\chrome.exe", "$env:LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe")) { if (Test-Path -LiteralPath $p) { $exe = $p; break } } }`,
      );
    } else if (kind === "yandex") {
      lookupLines.push(
        `if (-not $exe) { foreach ($p in @("$env:LOCALAPPDATA\\Yandex\\YandexBrowser\\Application\\browser.exe", "$env:ProgramFiles\\Yandex\\YandexBrowser\\Application\\browser.exe", "$env:ProgramFiles (x86)\\Yandex\\YandexBrowser\\Application\\browser.exe")) { if (Test-Path -LiteralPath $p) { $exe = $p; break } } }`,
      );
    }
  }

  return [
    "$exe = $null",
    ...lookupLines,
    "if (-not $exe) { exit 2 }",
    "$profile = Join-Path $env:LOCALAPPDATA 'herdr-forge-companion\\profile'",
    "New-Item -ItemType Directory -Force -Path $profile | Out-Null",
    `Start-Process -FilePath $exe -ArgumentList @(${psQuote(`--app=${url}`)}, "--user-data-dir=$profile", "--new-window")`,
  ].join("; ");
}

function windowsFocusScript(windowId) {
  const prefix = `Forge [${windowId}]`;
  return `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class HerdrForgeFocus {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  public static bool Raise(string prefix) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, _) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(256);
      if (GetWindowText(h, sb, sb.Capacity) > 0 && sb.ToString().StartsWith(prefix, StringComparison.Ordinal)) {
        found = h;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9);
    return SetForegroundWindow(found);
  }
}
"@
[void][HerdrForgeFocus]::Raise(${psQuote(prefix)})
`.trim();
}

export async function launchCompanionWindow(url, config, { platform, cx }) {
  if (!SAFE_URL.test(url)) return false;
  if (!config.appMode) {
    cx.open_url(url);
    return true;
  }

  if (platform === "windows") {
    const script = windowsLaunchScript(url, config.browser);
    const result = await exec(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
      { timeout: 10_000 },
    ).catch(() => null);
    if (result && result.code === 0) return true;
    cx.open_url(url);
    return true;
  }

  if (platform === "macos") {
    const appName =
      config.browser === "edge"
        ? "Microsoft Edge"
        : config.browser === "chrome" || config.browser === "auto"
          ? "Google Chrome"
          : config.browser;
    const result = await exec("open", ["-na", appName, "--args", `--app=${url}`, "--new-window"], {
      timeout: 10_000,
    }).catch(() => null);
    if (result && result.code === 0) return true;
    cx.open_url(url);
    return true;
  }

  // Linux
  const bins =
    config.browser && config.browser !== "auto"
      ? [config.browser]
      : ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"];
  for (const bin of bins) {
    const cmd = `nohup ${bin} --app='${url}' --new-window >/dev/null 2>&1 &`;
    const result = await exec("sh", ["-c", `command -v ${bin} >/dev/null 2>&1 && (${cmd})`], {
      timeout: 5_000,
    }).catch(() => null);
    if (result && result.code === 0) return true;
  }
  cx.open_url(url);
  return true;
}

export async function focusCompanionWindow({ platform, window: windowId = "herdr" }) {
  const safeWindow = /^[a-z0-9][a-z0-9_-]{0,31}$/.test(windowId) ? windowId : "herdr";
  if (platform === "windows") {
    await exec(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", windowsFocusScript(safeWindow)],
      { timeout: 5_000 },
    ).catch(() => null);
    return;
  }
  if (platform === "macos") {
    await exec(
      "osascript",
      [
        "-e",
        'tell application "System Events" to set frontmost of (first process whose name contains "Chrome" or name contains "Edge") to true',
      ],
      { timeout: 5_000 },
    ).catch(() => null);
    return;
  }
  if (platform === "linux") {
    await exec("wmctrl", ["-a", `Forge [${safeWindow}]`], { timeout: 3_000 }).catch(() => null);
  }
}
