/**
 * Entry point for the web adapter. It (1) loads the icon font, (2) mounts the
 * palette and (3) subscribes a SECOND view — the inspector — to the same kernel.
 * Neither view knows about the other; both are pure functions of headless state.
 */
import "@phosphor-icons/web/regular";
import "./web/styles.css";
import { mountPalette } from "./web/palette.js";

const kernel = mountPalette(document.body);

// Default light mode (CSS default) — make it explicit for the theme commands.
document.documentElement.dataset.theme = "light";

/* ── Live inspector: render headless state as plain text ──────────────── */
const inspector = document.getElementById("inspector");
if (inspector) {
  const set = (field: string, value: string) => {
    const node = inspector.querySelector(`[data-f="${field}"]`);
    if (node) node.textContent = value;
  };
  kernel.subscribe((s) => {
    set("phase", s.phase);
    set("mode", `${s.modeId} · ${s.surface}`);
    set("crumb", s.breadcrumb.length ? s.breadcrumb.join(" › ") : "—");
    set("query", s.query || "—");
    set("selected", String(s.selected));
    const count =
      s.surface === "hud"
        ? s.hud.length
        : s.surface === "canvas"
        ? s.canvas.length
        : s.mode === "list"
        ? s.candidates.length
        : s.params.length;
    set("count", String(count));
    set("values", Object.keys(s.values).length ? JSON.stringify(s.values) : "{}");
  });
}
