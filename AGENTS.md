# Forge Companion

Standalone Herdr App mod with zero npm dependencies.

- Pure logic lives in `mods/forge-companion/resolve.js` and is tested with `node --test test/*.test.mjs`.
- Keep personal workspace paths, hub URLs, and machine names out of this repository; per-machine settings live in `<herdr-app-home>/forge-companion.json`.
- Validate the installed mod with `herdr-app check` after every change.
