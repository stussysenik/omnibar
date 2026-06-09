/**
 * ─────────────────────────────────────────────────────────────────────────
 * WEB RENDER ADAPTER  ·  src/web/palette.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * The "dumb" frontend. It renders `PaletteState` and forwards intents — it
 * computes nothing. The top of the panel is the BRIDGE: a row of modes that
 * re-lenses everything below. Beneath it, the body renders one of four things,
 * chosen by the state, never by this file's own logic:
 *
 *   • params surface → live parameter controls
 *   • list surface   → candidate rows (with keyed reconciliation for streaming)
 *   • hud surface    → always-on control gauges (Control mode)
 *   • canvas surface → a chat + node board (Canvas mode)
 *
 * Re-skin or re-platform by rewriting only this file.
 */
import { PaletteKernel } from "../core/kernel.js";
import type { ParamValue, ParamView, PaletteState } from "../core/types.js";

type SetFn = (id: string, value: ParamValue) => void;

export function mountPalette(root: HTMLElement) {
  const kernel = new PaletteKernel();
  let current: PaletteState = kernel.getState();

  /* ── Skeleton ─────────────────────────────────────────────────────── */
  const overlay = el("div", "omni-overlay");
  const panel = el("div", "omni-panel");

  const bridge = el("div", "omni-bridge");
  const blurb = el("div", "omni-blurb");
  const crumb = el("div", "omni-crumb");

  const header = el("div", "omni-header");
  const back = el("button", "omni-back");
  back.innerHTML = `<i class="ph ph-caret-left"></i>`;
  const input = document.createElement("input");
  input.className = "omni-input";
  input.type = "text";
  input.spellcheck = false;
  input.autocomplete = "off";
  const phaseDot = el("span", "omni-phase");
  header.append(back, input, phaseDot);

  const body = el("div", "omni-body");
  const footer = el("div", "omni-footer");

  panel.append(bridge, blurb, crumb, header, body, footer);
  overlay.append(panel);
  root.append(overlay);

  const rowNodes = new Map<string, HTMLElement>();
  let inputContext = "";
  let lastSurface = "";

  /* ── Subscribe ────────────────────────────────────────────────────── */
  kernel.subscribe((state) => {
    current = state;
    overlay.classList.toggle("visible", state.phase !== "idle");
    if (state.phase === "idle") {
      rowNodes.clear();
      body.replaceChildren();
      input.value = "";
      inputContext = "";
      lastSurface = "";
      return;
    }

    renderBridge(bridge, blurb, state, kernel);

    crumb.classList.toggle("show", state.breadcrumb.length > 1);
    crumb.textContent = state.breadcrumb.join("  ›  ");
    back.classList.toggle("show", state.breadcrumb.length > 1);
    phaseDot.dataset.generating = String(state.generating);

    const surfaceKey = state.mode === "params" ? "params" : state.surface;
    if (surfaceKey !== lastSurface) {
      rowNodes.clear();
      body.replaceChildren();
      lastSurface = surfaceKey;
    }

    syncInput(state);

    if (state.mode === "params") {
      renderParams(body, state, kernel);
      setFooter(footer, "params");
    } else if (state.surface === "hud") {
      renderHud(body, state, kernel);
      setFooter(footer, "hud");
    } else if (state.surface === "canvas") {
      renderCanvas(body, state, kernel);
      setFooter(footer, "canvas");
    } else {
      renderList(body, rowNodes, state, kernel);
      setFooter(footer, "list", state);
    }
  });

  /* ── Input binding (surface-aware) ────────────────────────────────── */
  function syncInput(state: PaletteState) {
    if (state.mode === "params") {
      const focused = state.params[state.selected];
      if (focused?.spec.kind === "text") {
        input.readOnly = false;
        input.placeholder = focused.spec.placeholder ?? focused.spec.label;
        const ctx = `param:${focused.spec.id}`;
        if (inputContext !== ctx) {
          inputContext = ctx;
          input.value = String(focused.value ?? "");
          focusSoon();
        }
      } else {
        input.readOnly = true;
        input.value = "";
        input.placeholder = "↔ adjust   ↑↓ move   ↵ run";
        inputContext = `param:${state.selected}`;
      }
      return;
    }
    input.readOnly = false;
    const ph =
      state.surface === "hud"
        ? "Filter controls…"
        : state.surface === "canvas"
        ? "Describe what to prototype, then ↵"
        : "Type a command, or just say what you want…";
    input.placeholder = ph;
    const ctx = `surface:${state.surface}`;
    if (inputContext !== ctx) {
      inputContext = ctx;
      if (state.surface === "canvas") input.value = "";
    }
    if (state.surface !== "canvas" && input.value !== state.query) {
      input.value = state.query;
    }
  }

  function focusSoon() {
    requestAnimationFrame(() => input.focus());
  }

  input.addEventListener("input", () => {
    if (current.mode === "params") {
      const focused = current.params[current.selected];
      if (focused?.spec.kind === "text") kernel.setValue(focused.spec.id, input.value);
    } else if (current.surface === "canvas") {
      // chat draft is local to the input; nothing to publish until Enter
    } else {
      kernel.setQuery(input.value);
    }
  });

  /* ── Keyboard ─────────────────────────────────────────────────────── */
  input.addEventListener("keydown", (e) => {
    // Mode bridge shortcuts (⌘1..⌘5 and Tab) work everywhere.
    if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
      const m = current.modes[Number(e.key) - 1];
      if (m) {
        e.preventDefault();
        kernel.setMode(m.id);
        focusSoon();
      }
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const i = current.modes.findIndex((m) => m.active);
      const next = (i + (e.shiftKey ? -1 : 1) + current.modes.length) % current.modes.length;
      kernel.setMode(current.modes[next].id);
      focusSoon();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      kernel.close();
      return;
    }

    if (current.mode === "params") return paramKeys(e, current, kernel, input);
    if (current.surface === "canvas") return canvasKeys(e, input, kernel);
    if (current.surface === "hud") return; // hud is mouse-driven
    return listKeys(e, current, kernel, input);
  });

  back.addEventListener("click", () => {
    if (!kernel.back()) kernel.close();
    input.focus();
  });

  /* ── Global summon ────────────────────────────────────────────────── */
  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (kernel.getState().phase !== "idle") kernel.close();
      else {
        kernel.open();
        focusSoon();
      }
    }
  });
  overlay.addEventListener("mousedown", (e) => {
    if (e.target === overlay) kernel.close();
  });

  return kernel;
}

/* ═══════════════════════════════════════════════════════════════════════
   BRIDGE
   ═══════════════════════════════════════════════════════════════════════ */

function renderBridge(
  bridge: HTMLElement,
  blurb: HTMLElement,
  state: PaletteState,
  kernel: PaletteKernel
) {
  bridge.replaceChildren();
  state.modes.forEach((m, i) => {
    const chip = el("button", "bridge-mode");
    chip.classList.toggle("active", m.active);
    chip.innerHTML = `
      <i class="ph ${m.icon}"></i>
      <span class="bridge-label">${escape(m.label)}</span>
      <span class="bridge-key">⌘${i + 1}</span>`;
    chip.addEventListener("click", () => kernel.setMode(m.id));
    bridge.append(chip);
  });
  const active = state.modes.find((m) => m.active);
  blurb.textContent = active?.blurb ?? "";
}

/* ═══════════════════════════════════════════════════════════════════════
   LIST SURFACE
   ═══════════════════════════════════════════════════════════════════════ */

function renderList(
  list: HTMLElement,
  rowNodes: Map<string, HTMLElement>,
  state: PaletteState,
  kernel: PaletteKernel
) {
  list.className = "omni-body omni-list";
  const seen = new Set<string>();
  let prev: HTMLElement | null = null;

  state.candidates.forEach((cand, i) => {
    seen.add(cand.key);
    let row = rowNodes.get(cand.key);
    if (!row) {
      row = buildRow();
      rowNodes.set(cand.key, row);
      row.addEventListener("mousemove", () => {
        const s = kernel.getState().selected;
        if (s !== i) kernel.move(i - s);
      });
      row.addEventListener("click", () => {
        kernel.move(i - kernel.getState().selected);
        void activate(kernel, i);
      });
    }
    updateRow(row, cand);
    const anchor = prev ? prev.nextSibling : list.firstChild;
    if (row !== anchor) list.insertBefore(row, anchor);
    row.classList.toggle("selected", i === state.selected);
    prev = row;
  });

  for (const [key, node] of rowNodes) {
    if (!seen.has(key)) {
      node.remove();
      rowNodes.delete(key);
    }
  }

  list.querySelector(".omni-empty")?.remove();
  if (state.candidates.length === 0) {
    const empty = el("div", "omni-empty");
    empty.textContent = state.generating
      ? "Thinking…"
      : state.query.trim()
      ? "No matches. Try rephrasing."
      : "Start typing…";
    list.append(empty);
  }
}

function buildRow(): HTMLElement {
  const row = el("div", "omni-row enter");
  row.innerHTML = `
    <span class="row-icon"></span>
    <span class="row-body">
      <span class="row-title"></span>
      <span class="row-sub"></span>
    </span>
    <span class="row-meta">
      <span class="trust"></span>
      <span class="intent"></span>
      <span class="lane-badge"></span>
    </span>`;
  requestAnimationFrame(() => row.classList.remove("enter"));
  return row;
}

type Cand = PaletteState["candidates"][number];
function updateRow(row: HTMLElement, cand: Cand) {
  row.dataset.lane = cand.lane;
  q(row, ".row-icon").textContent = cand.icon ?? "›";
  q(row, ".row-title").textContent = cand.title;
  q(row, ".row-sub").textContent = cand.subtitle ?? cand.rationale ?? "";
  q(row, ".lane-badge").textContent = cand.lane;
  const intentEl = q(row, ".intent");
  intentEl.innerHTML =
    cand.intent === "drill"
      ? `<i class="ph ph-caret-right"></i>`
      : cand.intent === "configure"
      ? `<i class="ph ph-sliders-horizontal"></i>`
      : "";
  const trust = q(row, ".trust");
  trust.dataset.level = cand.trust;
  trust.textContent =
    cand.trust === "trusted" ? "" : cand.trust === "needs-confirm" ? "confirm" : "blocked";
}

/* ═══════════════════════════════════════════════════════════════════════
   PARAMS SURFACE
   ═══════════════════════════════════════════════════════════════════════ */

function renderParams(body: HTMLElement, state: PaletteState, kernel: PaletteKernel) {
  body.className = "omni-body omni-params";
  body.replaceChildren();
  state.params.forEach((pv, i) => {
    const wrap = paramBlock(pv, i === state.selected, (id, v) => kernel.setValue(id, v));
    wrap.addEventListener("mousedown", () => {
      const s = kernel.getState().selected;
      if (s !== i) kernel.move(i - s);
    });
    body.append(wrap);
  });
}

/* ═══════════════════════════════════════════════════════════════════════
   HUD SURFACE  (Control mode)
   ═══════════════════════════════════════════════════════════════════════ */

function renderHud(body: HTMLElement, state: PaletteState, kernel: PaletteKernel) {
  body.className = "omni-body omni-hud";
  body.replaceChildren();
  if (state.hud.length === 0) {
    const empty = el("div", "omni-empty");
    empty.textContent = "No controls match.";
    body.append(empty);
    return;
  }
  for (const block of state.hud) {
    const card = el("div", "hud-card");
    const head = el("div", "hud-head");
    head.innerHTML = `<span class="hud-icon">${block.icon ?? "●"}</span><span class="hud-title">${escape(
      block.title
    )}</span>`;
    const apply = el("button", "hud-apply");
    apply.innerHTML = `<i class="ph ph-play"></i>`;
    apply.title = "Apply";
    apply.addEventListener("click", () => void kernel.runHud(block.commandId));
    head.append(apply);
    card.append(head);

    for (const pv of block.params) {
      const wrap = paramBlock(pv, false, (id, v) =>
        kernel.setHudValue(block.commandId, id, v)
      );
      card.append(wrap);
    }
    body.append(card);
  }
}

/* ═══════════════════════════════════════════════════════════════════════
   CANVAS SURFACE  (Canvas mode)
   ═══════════════════════════════════════════════════════════════════════ */

function renderCanvas(body: HTMLElement, state: PaletteState, kernel: PaletteKernel) {
  body.className = "omni-body omni-canvas";
  body.replaceChildren();

  const board = el("div", "canvas-board");
  for (const msg of state.canvas) {
    const m = el("div", `canvas-msg ${msg.role}`);
    m.textContent = msg.text;
    board.append(m);
  }
  body.append(board);
  requestAnimationFrame(() => (board.scrollTop = board.scrollHeight));

  // Node rail: drop any command as a node.
  const rail = el("div", "canvas-rail");
  const label = el("span", "rail-label");
  label.textContent = "drop a node:";
  rail.append(label);
  for (const cand of state.candidates.length ? state.candidates : browseRail(state)) {
    const chip = el("button", "rail-chip");
    chip.innerHTML = `<span>${cand.icon ?? "●"}</span> ${escape(cand.title)}`;
    chip.addEventListener("click", () => kernel.placeNode(cand.plan.commandId));
    rail.append(chip);
  }
  body.append(rail);
}

/** Canvas rail uses the inspector-visible browse set; fall back gracefully. */
function browseRail(state: PaletteState): Cand[] {
  return state.candidates;
}

/* ═══════════════════════════════════════════════════════════════════════
   SHARED PARAM CONTROL BUILDER
   ═══════════════════════════════════════════════════════════════════════ */

function paramBlock(pv: ParamView, selected: boolean, onSet: SetFn): HTMLElement {
  const wrap = el("div", "omni-param");
  wrap.classList.toggle("selected", selected);
  const labelRow = el("div", "param-label");
  labelRow.innerHTML = `<span>${escape(pv.spec.label)}</span><span class="param-value">${formatValue(
    pv
  )}</span>`;
  wrap.append(labelRow);
  wrap.append(buildControl(pv, onSet));
  const hint = (pv.spec as { hint?: string }).hint;
  if (pv.spec.kind !== "text" && hint) {
    const h = el("div", "param-hint");
    h.textContent = hint;
    wrap.append(h);
  }
  return wrap;
}

function buildControl(pv: ParamView, onSet: SetFn): HTMLElement {
  const id = pv.spec.id;
  switch (pv.spec.kind) {
    case "slider": {
      const spec = pv.spec;
      const track = el("div", "ctrl-slider");
      const fill = el("div", "slider-fill");
      const thumb = el("div", "slider-thumb");
      track.append(fill, thumb);
      const pct = (n: number) => ((n - spec.min) / (spec.max - spec.min)) * 100;
      const paint = (v: number) => {
        fill.style.width = `${pct(v)}%`;
        thumb.style.left = `${pct(v)}%`;
      };
      paint(pv.value as number);
      const fromEvent = (clientX: number) => {
        const r = track.getBoundingClientRect();
        const ratio = clamp01((clientX - r.left) / r.width);
        const raw = spec.min + ratio * (spec.max - spec.min);
        onSet(id, Math.round(raw / spec.step) * spec.step);
      };
      const onMove = (e: PointerEvent) => fromEvent(e.clientX);
      track.addEventListener("pointerdown", (e) => {
        track.setPointerCapture(e.pointerId);
        fromEvent(e.clientX);
        track.addEventListener("pointermove", onMove);
      });
      track.addEventListener("pointerup", (e) => {
        track.releasePointerCapture(e.pointerId);
        track.removeEventListener("pointermove", onMove);
      });
      return track;
    }
    case "counter": {
      const spec = pv.spec;
      const wrap = el("div", "ctrl-counter");
      const dec = el("button", "counter-btn");
      dec.textContent = "−";
      const val = el("span", "counter-val");
      val.textContent = `${pv.value}${spec.unit ?? ""}`;
      const inc = el("button", "counter-btn");
      inc.textContent = "+";
      dec.addEventListener("click", () => onSet(id, (pv.value as number) - spec.step));
      inc.addEventListener("click", () => onSet(id, (pv.value as number) + spec.step));
      wrap.append(dec, val, inc);
      return wrap;
    }
    case "toggle": {
      const sw = el("div", "ctrl-toggle");
      sw.classList.toggle("on", pv.value as boolean);
      sw.append(el("span", "toggle-knob"));
      sw.addEventListener("click", () => onSet(id, !(pv.value as boolean)));
      return sw;
    }
    case "select": {
      const spec = pv.spec;
      const seg = el("div", "ctrl-select");
      for (const opt of spec.options) {
        const chip = el("button", "select-chip");
        chip.textContent = opt.label;
        chip.classList.toggle("on", opt.value === pv.value);
        chip.addEventListener("click", () => onSet(id, opt.value));
        seg.append(chip);
      }
      return seg;
    }
    case "text": {
      const box = el("div", "ctrl-text");
      box.textContent = String(pv.value) || (pv.spec.placeholder ?? "Type above to edit…");
      box.classList.toggle("placeholder", !String(pv.value));
      return box;
    }
  }
}

/* ═══════════════════════════════════════════════════════════════════════
   KEYBOARD HANDLERS
   ═══════════════════════════════════════════════════════════════════════ */

function listKeys(
  e: KeyboardEvent,
  state: PaletteState,
  kernel: PaletteKernel,
  input: HTMLInputElement
) {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    kernel.move(1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    kernel.move(-1);
  } else if (e.key === "Enter" || e.key === "ArrowRight") {
    if (e.key === "ArrowRight" && input.selectionStart !== input.value.length) return;
    e.preventDefault();
    void activate(kernel, state.selected);
  } else if (e.key === "ArrowLeft" || e.key === "Backspace") {
    if (input.value.length === 0 || (e.key === "ArrowLeft" && input.selectionStart === 0)) {
      if (kernel.getState().breadcrumb.length > 1) {
        e.preventDefault();
        kernel.back();
      }
    }
  }
}

function paramKeys(
  e: KeyboardEvent,
  state: PaletteState,
  kernel: PaletteKernel,
  input: HTMLInputElement
) {
  const focused = state.params[state.selected];
  const isText = focused?.spec.kind === "text";
  if (e.key === "ArrowDown") {
    e.preventDefault();
    kernel.move(1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    kernel.move(-1);
  } else if (e.key === "Enter") {
    e.preventDefault();
    void kernel.commit();
  } else if (e.key === " " && focused?.spec.kind === "toggle") {
    e.preventDefault();
    kernel.setValue(focused.spec.id, !(focused.value as boolean));
  } else if (e.key === "ArrowRight" && !isText) {
    e.preventDefault();
    kernel.adjust(1);
  } else if (e.key === "ArrowLeft" && !isText) {
    e.preventDefault();
    kernel.adjust(-1);
  } else if (e.key === "Backspace" && !isText && input.value.length === 0) {
    e.preventDefault();
    kernel.back();
  }
}

function canvasKeys(e: KeyboardEvent, input: HTMLInputElement, kernel: PaletteKernel) {
  if (e.key === "Enter") {
    e.preventDefault();
    kernel.sendChat(input.value);
    input.value = "";
  }
}

async function activate(kernel: PaletteKernel, index: number) {
  const result = await kernel.activate(index);
  if (result === "blocked") {
    const panel = document.querySelector(".omni-panel");
    panel?.classList.add("shake");
    setTimeout(() => panel?.classList.remove("shake"), 400);
  }
}

/* ═══════════════════════════════════════════════════════════════════════
   FOOTERS + helpers
   ═══════════════════════════════════════════════════════════════════════ */

function setFooter(footer: HTMLElement, kind: string, state?: PaletteState) {
  const lanes = `
    <span class="hint lane-key"><i class="dot literal"></i>literal</span>
    <span class="hint lane-key"><i class="dot grammar"></i>grammar</span>
    <span class="hint lane-key"><i class="dot generative"></i>generative</span>`;
  if (kind === "params") {
    footer.innerHTML = `
      <span class="hint"><kbd>↑↓</kbd> move</span>
      <span class="hint"><kbd>←→</kbd> adjust</span>
      <span class="hint"><kbd>↵</kbd> run</span>
      <span class="grow"></span>
      <span class="hint"><kbd>⇥</kbd> switch mode</span>`;
  } else if (kind === "hud") {
    footer.innerHTML = `
      <span class="hint">drag to tune · <i class="ph ph-play"></i> applies live</span>
      <span class="grow"></span>
      <span class="hint"><kbd>⌘1–5</kbd> modes</span>`;
  } else if (kind === "canvas") {
    footer.innerHTML = `
      <span class="hint"><kbd>↵</kbd> send</span>
      <span class="hint">click a node to drop it</span>
      <span class="grow"></span>
      <span class="hint"><kbd>⌘1–5</kbd> modes</span>`;
  } else {
    footer.innerHTML = `
      <span class="hint"><kbd>↑↓</kbd> move</span>
      <span class="hint"><kbd>→</kbd> open</span>
      <span class="hint"><kbd>↵</kbd> run</span>
      ${state && state.breadcrumb.length > 1 ? '<span class="hint"><kbd>←</kbd> back</span>' : ""}
      <span class="grow"></span>${lanes}`;
  }
}

function formatValue(pv: ParamView): string {
  const v = pv.value;
  switch (pv.spec.kind) {
    case "slider":
    case "counter":
      return `${v}${pv.spec.unit ?? ""}`;
    case "toggle":
      return (v as boolean) ? "On" : "Off";
    case "select": {
      const opt = pv.spec.options.find((o) => o.value === v);
      return opt?.label ?? String(v);
    }
    case "text":
      return String(v) ? `“${truncate(String(v), 24)}”` : "—";
  }
}

function el(tag: string, cls: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  return n;
}
function q(root: HTMLElement, sel: string): HTMLElement {
  return root.querySelector(sel) as HTMLElement;
}
function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
function escape(s: string): string {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

export type { PaletteState, ParamValue };
