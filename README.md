# Forge Companion for Herdr App

A standalone [Herdr App](https://github.com/herdrdev/herdr-app) mod that pairs Herdr with a dedicated [Forge](https://github.com/ZDreamer2/forge) browser window. Pin it above the machine controls in a personal layout, or use the floating pill without editing a layout.

## What it does

- **Single dedicated `--app` Forge window (no tab spam):** Launches one app-mode Chromium window (Edge, Chrome, or Yandex Browser, with its own profile) in `?window=herdr` mode, keeping the full Forge React + Pierre review UI. Set `"hideSidebar": true` in `forge-companion.json` if you also want to hide Forge's left sidebar (`?sidebar=hidden`).
- **Reuses the open window:** Clicking **Forge** (or running a command/hotkey) navigates the already-open window in place via Forge Server's `/api/remote-window/navigate` endpoint and brings it to the foreground.
- **Jump to a view:** Hover the sidebar row for **Issue** (roadmap), **ChunkPlan** (the current issue's default plan) and **Changes** (working changes). If no plan is available, a notice appears and your current view stays open. Click the Forge icon or workspace name to resume instead. The command palette offers the same destinations, including in rail and floating modes.
- **Auto-follow active Space:** Toggle **Auto** to silently switch the dedicated Forge window whenever you change Spaces in Herdr, without stealing focus.
- **Remote/WSL Spaces:** Resolves Spaces via a Forge Hub (`workspaceRoot`) first, falling back to `.env` (`ZD_AI_FORGE_PORT`) on the Space's owning machine.

## Install

1. Copy `mods/forge-companion` into your Herdr app home (`~/.config/herdr-app/mods/forge-companion`, or `%USERPROFILE%\.config\herdr-app\mods\forge-companion` on Windows).
2. Optionally copy `config.example.json` to `<app-home>/forge-companion.json` and set `hubUrl` (for multi-workspace Forge Hubs). Without it, the mod falls back to `ZD_AI_FORGE_PORT` in each Space's `.env`.
3. Validate with `herdr-app check <app-home>/mods/forge-companion`.
4. Choose one placement below on the machine displaying the Herdr window.

### Sidebar row

Use a personal layout based on `main`. If you don't have one, run `herdr-app do layout.clone --name main --as my-workspace`. Do not edit shipped layouts. In `layouts/<your-layout>.json`, insert this block in the `sidebar` column's `children` immediately before `sidebar-footer`, separating siblings with commas:

```json
{
  "id": "forge-companion",
  "type": "block",
  "size": { "px": 36 },
  "content": { "mod": "forge-companion" }
}
```

Herdr reloads the layout automatically. Check `herdr-app status` for errors. The row uses icons with tooltips on narrower sidebars and just the Forge button in the folded rail. No other custom mods are required. To undo, remove this block or switch back to your previous layout.

### Floating pill (any layout without the row)

Open the command palette (`Ctrl+Shift+P`) and run **Forge Companion: Toggle pill**. Drag the pill wherever you like; Herdr remembers its spot and reopens it automatically on restart.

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
