// Forge Companion: kept floating pill for Herdr App that opens/focuses a dedicated Forge
// browser window and optionally auto-follows the active Herdr Space.

import { View, div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, nextCommand, notify, props, spaces, theme, window as appWindow } from "herdr";
import { loadConfig, navigateRemoteWindow, resolveSpaceServer } from "./bridge.js";
import { focusCompanionWindow, launchCompanionWindow } from "./browser.js";
import { buildTargetUrl } from "./resolve.js";

const FOLLOW_STORAGE_KEY = "forge-companion.autoFollow";
const FOLLOW_DEBOUNCE_MS = 120;
const RECENT_WINDOW_MS = 15_000;
const RETRY_DELAYS_MS = [250, 500, 1_000, 1_500];
const OPEN_RETRY_WINDOW_MS = 3_000;
const OPEN_RETRY_DELAY_MS = 400;

function readSavedFollow() {
  try {
    const raw = localStorage.getItem(FOLLOW_STORAGE_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {}
  return null;
}

function saveFollow(value) {
  try {
    localStorage.setItem(FOLLOW_STORAGE_KEY, value ? "true" : "false");
  } catch {}
}

export default class ForgeCompanion extends View {
  init(_props, cx) {
    this.autoFollow = readSavedFollow();
    this.busy = false;
    this.connected = false;
    this.retrying = false;
    this.lastSyncedName = null;
    this.matched = null;
    this.lastSpaceKey = null;
    this.lastDeliveredAt = 0;
    this.followToken = 0;
    this.followTimer = null;

    if (checking()) return;

    cx.spawn(async (cx) => {
      const config = await loadConfig(true);
      if (this.autoFollow === null) this.autoFollow = config.autoFollow;
      await this.syncActiveSpace(cx, { follow: false });
      cx.notify();
    });

    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        try {
          if (command === "open") await this.openView("resume", cx);
          else if (command === "issue") await this.openView("issue", cx);
          else if (command === "changes") await this.openView("changes", cx);
          else if (command === "toggle-follow") this.toggleFollow(cx);
        } catch (error) {
          try {
            console.log("forge-companion command failed", command, String(error));
          } catch {}
        }
        cx.notify();
      }
    });
  }

  activeSpace() {
    return spaces().find((s) => s.active) ?? null;
  }

  toggleFollow(cx) {
    const next = !(this.autoFollow ?? true);
    this.autoFollow = next;
    saveFollow(next);
    if (next) this.scheduleFollow(cx);
    cx.notify();
  }

  scheduleFollow(cx) {
    this.followTimer?.cancel();
    const token = ++this.followToken;
    this.followTimer = cx.timer.after(FOLLOW_DEBOUNCE_MS, (cx) => {
      this.followTimer = null;
      if (token !== this.followToken) return;
      cx.spawn(async (cx) => {
        await this.syncActiveSpace(cx, { follow: this.autoFollow !== false, token });
        cx.notify();
      });
    });
  }

  async syncActiveSpace(cx, { follow, token = this.followToken } = {}) {
    const space = this.activeSpace();
    if (!space) {
      this.matched = null;
      return;
    }
    const config = await loadConfig();
    if (token !== this.followToken) return;
    const resolved = await resolveSpaceServer(space, config);
    if (token !== this.followToken) return;
    this.matched = resolved ? { spaceId: space.id, ...resolved } : null;
    if (!follow || !resolved) return;

    const url = buildTargetUrl(resolved.origin, {
      view: "resume",
      window: config.window,
      hideSidebar: config.hideSidebar,
    });
    if (!url) return;
    let result = await navigateRemoteWindow(resolved.controlOrigin, { window: config.window, url });
    if (token !== this.followToken) return;

    // Stepped retries cover cold-start and occluded Chromium page loads on single-monitor setups.
    if (!result.delivered && Date.now() - this.lastDeliveredAt < RECENT_WINDOW_MS) {
      this.retrying = true;
      cx.notify();
      try {
        for (const delay of RETRY_DELAYS_MS) {
          await cx.sleep(delay);
          if (token !== this.followToken) return;
          result = await navigateRemoteWindow(resolved.controlOrigin, { window: config.window, url });
          if (token !== this.followToken) return;
          if (result.delivered) break;
        }
      } finally {
        if (token === this.followToken) this.retrying = false;
      }
    }
    if (result.delivered) {
      this.connected = true;
      this.lastDeliveredAt = Date.now();
      this.lastSyncedName = resolved.name;
    } else {
      this.connected = false;
      this.lastSyncedName = null;
    }
  }

  async openView(view, cx) {
    if (this.busy) return;
    this.busy = true;
    cx.notify();
    try {
      const space = this.activeSpace();
      const config = await loadConfig(true);
      const resolved = space ? await resolveSpaceServer(space, config, { force: true }) : null;
      this.matched = resolved && space ? { spaceId: space.id, ...resolved } : null;
      if (!resolved) {
        notify({
          title: "Forge Companion",
          body: space
            ? `No Forge server found for "${space.name}". Check forge-companion.json or ZD_AI_FORGE_PORT.`
            : "No active Space.",
          level: "warning",
          timeout: 4000,
        });
        return;
      }

      const url = buildTargetUrl(resolved.origin, {
        view,
        window: config.window,
        hideSidebar: config.hideSidebar,
      });
      if (!url) return;
      const platform = appWindow()?.platform ?? "windows";

      let result = await navigateRemoteWindow(resolved.controlOrigin, { window: config.window, url });
      if (!result.delivered && Date.now() - this.lastDeliveredAt < OPEN_RETRY_WINDOW_MS) {
        await cx.sleep(OPEN_RETRY_DELAY_MS);
        result = await navigateRemoteWindow(resolved.controlOrigin, { window: config.window, url });
      }
      if (result.delivered) {
        this.connected = true;
        this.lastDeliveredAt = Date.now();
        this.lastSyncedName = resolved.name;
        await focusCompanionWindow({ platform, window: config.window });
      } else {
        await launchCompanionWindow(url, config, { platform, cx });
        this.connected = true;
        this.lastDeliveredAt = Date.now();
        this.lastSyncedName = resolved.name;
      }
    } finally {
      this.busy = false;
      cx.notify();
    }
  }

  render(cx) {
    const t = theme();
    const space = this.activeSpace();
    const spaceKey = space ? `${space.id}::${space.machine ?? "local"}::${space.folder ?? ""}` : "";
    if (!checking() && spaceKey !== this.lastSpaceKey) {
      const hadPrevious = this.lastSpaceKey !== null;
      this.lastSpaceKey = spaceKey;
      if (hadPrevious) this.scheduleFollow(cx);
    }

    const follow = this.autoFollow !== false;
    const isMatched = Boolean(this.matched && space && this.matched.spaceId === space.id);
    const label = isMatched ? this.matched.name : "Forge";
    const followTip = !follow
      ? "Auto-follow active Space: OFF"
      : this.retrying
        ? "Auto-follow: ON · waiting for Forge window…"
        : this.connected && this.lastSyncedName
          ? `Auto-follow: ON · synced to ${this.lastSyncedName}`
          : "Auto-follow: ON · no Forge window connected";
    const followDotColor = !follow ? t.dim : this.retrying ? t.working : this.connected ? t.accent : t.muted;
    const stop = (_e, cx) => cx.stop_propagation();
    const overlayId = props()?.overlay;

    return h_flex()
      .id("forge-companion-pill")
      .h(32)
      .px(6)
      .gap(4)
      .items_center()
      .bg(t.popover)
      .text_color(t.foreground)
      .text_size(12)
      .child(
        div()
          .id("forge-drag-handle")
          .flex_none()
          .px(2)
          .tooltip("Drag to move Forge Companion")
          .child(image("mods/forge-companion/forge.svg").size(16)),
      )
      .child(
        h_flex()
          .id("forge-open-btn")
          .h(24)
          .px(7)
          .gap(5)
          .rounded(6)
          .items_center()
          .cursor_pointer()
          .text_color(isMatched ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(isMatched ? `Open / focus Forge (${this.matched.origin})` : "Open Forge for active Space")
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.spawn(async (cx) => {
              await this.openView("resume", cx);
            });
          })
          .child(div().max_w(120).truncate().font_medium().child(this.busy ? "Opening…" : label)),
      )
      .child(
        h_flex()
          .id("forge-follow-btn")
          .h(24)
          .px(6)
          .gap(5)
          .rounded(6)
          .items_center()
          .cursor_pointer()
          .when(follow, (el) => el.bg(t.selected).text_color(t.foreground))
          .when(!follow, (el) => el.text_color(t.muted))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(followTip)
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => this.toggleFollow(cx))
          .child(div().size(6).rounded(3).bg(followDotColor))
          .child("Auto"),
      )
      .when(Boolean(overlayId), (el) =>
        el.child(
          div()
            .id("forge-close-btn")
            .size(20)
            .rounded(5)
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .text_color(t.dim)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Hide Forge Companion pill")
            .on_mouse_down("left", stop)
            .on_click(() => closeOverlay(overlayId))
            .child("×"),
        ),
      );
  }
}
