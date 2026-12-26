# Forge Companion for Herdr App

A standalone, layout-agnostic [Herdr App](https://github.com/herdrdev/herdr-app) mod that pairs Herdr with a dedicated [Forge](https://github.com/ZDreamer2/forge) browser window — without maintaining a second UI or editing any Herdr layout.

## What it does

- **Single dedicated `--app` Forge window (no tab spam):** Launches one app-mode Chromium window (Edge, Chrome, or Yandex Browser, with its own profile) in `?window=herdr` mode, keeping the full Forge React + Pierre review UI. Set `"hideSidebar": true` in `forge-companion.json` if you also want to hide Forge's left sidebar (`?sidebar=hidden`).
- **Reuses the open window:** Clicking **Forge** (or running a command/hotkey) navigates the already-open window in place via Forge Server's `/api/remote-window/navigate` endpoint and brings it to the foreground.
- **Auto-follow active Space:** Toggle **Auto** on the floating pill to silently switch the dedicated Forge window whenever you change Spaces in Herdr, without stealing focus.
- **Works with any layout & remote/WSL Spaces:** Floats as a small kept draggable pill (`kind: "window", keep: true`) that works on stock `main`, `quiet-spaces`, `herdr-t3`, or any custom layout. Resolves Spaces via a Forge Hub (`workspaceRoot`) first, falling back to `.env` (`ZD_AI_FORGE_PORT`) on the Space's owning machine.

## Install

1. Copy `mods/forge-companion` into your Herdr app home (`~/.config/herdr-app/mods/forge-companion`, or `%USERPROFILE%\.config\herdr-app\mods\forge-companion` on Windows).
2. Optionally copy `config.example.json` to `<app-home>/forge-companion.json` and set `hubUrl` (for multi-workspace Forge Hubs). Without it, the mod falls back to `ZD_AI_FORGE_PORT` in each Space's `.env`.
3. Validate with `herdr-app check <app-home>/mods/forge-companion`.
4. Open the command palette (`Ctrl+Shift+P`) and run **Forge Companion: Toggle pill**. Drag the pill wherever you like; Herdr remembers its spot and reopens it automatically on restart.

Optional keybinding in `keys.json`:

```json
{
  "global": {
    "ctrl-shift-g": "forge-companion.open"
  }
}
```

## Development

```sh
node --test test/*.test.mjs
herdr-app check mods/forge-companion
```
