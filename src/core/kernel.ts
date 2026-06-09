/**
 * ─────────────────────────────────────────────────────────────────────────
 * THE KERNEL  ·  src/core/kernel.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * The headless brain. It owns:
 *
 *   • The BRIDGE of modes. Switching a mode re-shapes the live command set and
 *     swaps the SURFACE (list / hud / canvas) — without reloading anything.
 *   • A NAVIGATION STACK of frames, so any mode's list can nest to any depth.
 *   • A PARAMETER ENGINE: bounds, stepping, clamping, value model.
 *   • RESOLUTION + EVALUATION of the three NLPCLI lanes, scoped to the mode.
 *   • Per-surface state: live HUD values and the canvas/chat transcript.
 *
 * Every renderer is a pure function of the published snapshot — the palette, and
 * the showcase inspector, both subscribe to the same object.
 */
import { evaluate } from "./evaluator.js";
import { generativeResolver } from "./generative.js";
import { DEFAULT_MODE, MODES } from "./modes.js";
import { grammarResolver, literalResolver } from "./parser.js";
import { COMMANDS } from "./registry.js";
import type {
  Candidate,
  Command,
  CanvasMessage,
  HudBlock,
  Mode,
  Param,
  ParamValue,
  ParamView,
  PaletteState,
  Resolver,
  Surface,
} from "./types.js";

interface IFrame {
  kind: "list" | "params";
  title: string;
  commands?: Command[];
  command?: Command;
  values?: Record<string, ParamValue>;
  query: string;
  selected: number;
  candidates: Candidate[];
}

type Listener = (state: PaletteState) => void;

export type Activation =
  | "ran"
  | "drilled"
  | "configuring"
  | "blocked"
  | "noop";

export class PaletteKernel {
  private stack: IFrame[] = [];
  private isOpen = false;
  private listeners = new Set<Listener>();
  private resolvers: Resolver[];

  private generation = 0;
  private inflight: AbortController | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private generating = false;

  /* Mode / surface state */
  private activeModeId = DEFAULT_MODE;
  private hudValues: Record<string, Record<string, ParamValue>> = {};
  private canvasMessages: CanvasMessage[] = [];

  constructor(private rootCommands: Command[] = COMMANDS) {
    this.resolvers = [literalResolver, grammarResolver, generativeResolver];
  }

  /* ── Subscription ───────────────────────────────────────────────────── */

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  private publish() {
    const snap = this.snapshot();
    for (const fn of this.listeners) fn(snap);
  }

  private snapshot(): PaletteState {
    const base = {
      modes: MODES.map((m) => ({
        id: m.id,
        label: m.label,
        icon: m.icon,
        blurb: m.blurb,
        active: m.id === this.activeModeId,
      })),
      modeId: this.activeModeId,
    };

    if (!this.isOpen || this.stack.length === 0) {
      return {
        phase: "idle",
        mode: "list",
        breadcrumb: [],
        query: "",
        candidates: [],
        params: [],
        values: {},
        selected: 0,
        generating: false,
        surface: this.activeMode().surface,
        hud: [],
        canvas: [],
        ...base,
      };
    }

    const top = this.top();
    const surface = this.currentSurface();
    return {
      phase: this.generating ? "resolving" : "settled",
      mode: top.kind,
      breadcrumb: this.stack.map((f) => f.title),
      query: top.query,
      candidates:
        top.kind !== "list"
          ? []
          : surface === "list"
          ? top.candidates
          : surface === "canvas"
          ? browse(this.shapedRoot()) // node rail for the canvas
          : [],
      params: top.kind === "params" ? this.paramViews(top) : [],
      values: top.values ?? {},
      selected: top.selected,
      generating: this.generating,
      surface: top.kind === "params" ? "list" : surface,
      hud: surface === "hud" ? this.hudBlocks(top.query) : [],
      canvas: surface === "canvas" ? this.canvasMessages : [],
      ...base,
    };
  }

  getState(): PaletteState {
    return this.snapshot();
  }

  private top(): IFrame {
    return this.stack[this.stack.length - 1];
  }

  private activeMode(): Mode {
    return MODES.find((m) => m.id === this.activeModeId) ?? MODES[0];
  }

  private shapedRoot(): Command[] {
    return this.activeMode().shape(this.rootCommands);
  }

  /** Surface only applies at the root list frame; deeper frames are list/params. */
  private currentSurface(): Surface {
    if (this.stack.length === 1 && this.top().kind === "list") {
      return this.activeMode().surface;
    }
    return "list";
  }

  /* ── Lifecycle + mode switching ─────────────────────────────────────── */

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.buildRoot();
    this.publish();
  }

  close() {
    this.cancelInflight();
    this.isOpen = false;
    this.stack = [];
    this.generating = false;
    this.publish();
  }

  /** THE BRIDGE. Switch lens; rebuild the root for the new surface. */
  setMode(id: string) {
    if (id === this.activeModeId || !MODES.some((m) => m.id === id)) return;
    this.cancelInflight();
    this.activeModeId = id;
    this.generating = false;
    if (this.isOpen) this.buildRoot();
    this.publish();
  }

  /** (Re)build the single root frame for the active mode + surface. */
  private buildRoot() {
    const mode = this.activeMode();
    const scope = this.shapedRoot();
    const root = this.listFrame("Search", scope);
    if (mode.surface === "list") {
      root.candidates = browse(scope);
    } else if (mode.surface === "hud") {
      this.initHud(scope);
    } else if (mode.surface === "canvas" && this.canvasMessages.length === 0) {
      this.canvasMessages = [
        {
          role: "ai",
          text:
            "This is the canvas. Describe what you want to prototype, or drop a command as a node.",
        },
      ];
    }
    this.stack = [root];
  }

  private listFrame(title: string, commands: Command[]): IFrame {
    return { kind: "list", title, commands, query: "", selected: 0, candidates: [] };
  }

  /* ── Query handling (list surface only) ─────────────────────────────── */

  setQuery(query: string) {
    const top = this.top();
    if (!top || top.kind !== "list") return;
    top.query = query;
    top.selected = 0;

    // On non-list surfaces the input is a filter (hud) or chat draft (canvas) —
    // no lanes, just re-render.
    if (this.currentSurface() !== "list") {
      this.publish();
      return;
    }

    this.cancelInflight();
    this.generation++;
    const gen = this.generation;

    if (!query.trim()) {
      top.candidates = browse(top.commands ?? []);
      this.generating = false;
      this.publish();
      return;
    }

    top.candidates = this.runSyncLanes(query, top);
    this.generating = true;
    this.publish();

    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.runGenerativeLane(query, gen, top);
    }, 160);
  }

  private runSyncLanes(query: string, frame: IFrame): Candidate[] {
    const ctx = {
      commands: frame.commands ?? [],
      signal: new AbortController().signal,
      depth: this.stack.length - 1,
    };
    const raw: Candidate[] = [];
    for (const r of this.resolvers) {
      if (r.lane === "generative") continue;
      const result = r.resolve(query, ctx);
      if (Array.isArray(result)) raw.push(...result);
    }
    return evaluate(raw);
  }

  private async runGenerativeLane(query: string, gen: number, frame: IFrame) {
    const controller = new AbortController();
    this.inflight = controller;
    const accumulated: Candidate[] = [...frame.candidates];
    try {
      const result = generativeResolver.resolve(query, {
        commands: frame.commands ?? [],
        signal: controller.signal,
        depth: this.stack.length - 1,
      });
      if (Symbol.asyncIterator in Object(result)) {
        for await (const cand of result as AsyncIterable<Candidate>) {
          if (gen !== this.generation || controller.signal.aborted) return;
          accumulated.push(cand);
          frame.candidates = evaluate(accumulated);
          frame.selected = Math.min(frame.selected, frame.candidates.length - 1);
          this.publish();
        }
      }
      if (gen === this.generation) {
        this.generating = false;
        this.publish();
      }
    } catch {
      if (gen === this.generation) {
        this.generating = false;
        this.publish();
      }
    }
  }

  /* ── Selection ──────────────────────────────────────────────────────── */

  move(delta: number) {
    const top = this.top();
    if (!top) return;
    const n =
      top.kind === "list" ? top.candidates.length : this.paramViews(top).length;
    if (n === 0) return;
    top.selected = (top.selected + delta + n) % n;
    this.publish();
  }

  /* ── Activation ─────────────────────────────────────────────────────── */

  async activate(index = this.top()?.selected ?? 0): Promise<Activation> {
    const top = this.top();
    if (!top || top.kind !== "list") return "noop";
    const cand = top.candidates[index];
    if (!cand) return "noop";
    if (cand.trust === "blocked") return "blocked";

    const cmd = this.findCommand(cand.plan.commandId, top.commands ?? []);
    if (!cmd) return "noop";

    if (cand.intent === "run" && cand.plan.args) {
      await this.runCommand(cmd, cand.plan.args);
      return "ran";
    }
    if (cmd.children) {
      const kids = await cmd.children();
      const frame = this.listFrame(cmd.title, kids);
      frame.candidates = browse(kids);
      this.stack.push(frame);
      this.publish();
      return "drilled";
    }
    if (cmd.params && cmd.params.length > 0) {
      this.stack.push(this.paramsFrame(cmd, cand.plan.args));
      this.publish();
      return "configuring";
    }
    await this.runCommand(cmd, cand.plan.args);
    return "ran";
  }

  /* ── Parameter engine ───────────────────────────────────────────────── */

  private paramsFrame(cmd: Command, seed?: Record<string, ParamValue>): IFrame {
    const values: Record<string, ParamValue> = {};
    for (const p of cmd.params ?? []) values[p.id] = seed?.[p.id] ?? defaultValue(p);
    return { kind: "params", title: cmd.title, command: cmd, values, query: "", selected: 0, candidates: [] };
  }

  private paramViews(frame: IFrame): ParamView[] {
    const specs = frame.command?.params ?? [];
    return specs.map((spec) => ({ spec, value: frame.values?.[spec.id] ?? defaultValue(spec) }));
  }

  adjust(direction: 1 | -1) {
    const top = this.top();
    if (!top || top.kind !== "params" || !top.values) return;
    const view = this.paramViews(top)[top.selected];
    if (!view) return;
    top.values[view.spec.id] = nudge(view.spec, view.value, direction);
    this.publish();
  }

  setValue(id: string, value: ParamValue) {
    const top = this.top();
    if (!top || top.kind !== "params" || !top.values) return;
    const spec = top.command?.params?.find((p) => p.id === id);
    if (!spec) return;
    top.values[id] = coerce(spec, value);
    this.publish();
  }

  async commit(): Promise<Activation> {
    const top = this.top();
    if (!top || top.kind !== "params" || !top.command) return "noop";
    await this.runCommand(top.command, top.values);
    return "ran";
  }

  /* ── HUD surface ────────────────────────────────────────────────────── */

  private initHud(commands: Command[]) {
    for (const cmd of commands) {
      this.hudValues[cmd.id] ??= {};
      for (const p of cmd.params ?? []) {
        this.hudValues[cmd.id][p.id] ??= defaultValue(p);
      }
    }
  }

  private hudBlocks(filter: string): HudBlock[] {
    const q = filter.trim().toLowerCase();
    return this.shapedRoot()
      .filter((c) => !q || c.title.toLowerCase().includes(q))
      .map((cmd) => ({
        commandId: cmd.id,
        title: cmd.title,
        icon: cmd.icon,
        params: (cmd.params ?? []).map((spec) => ({
          spec,
          value: this.hudValues[cmd.id]?.[spec.id] ?? defaultValue(spec),
        })),
      }));
  }

  /** Live-tune a HUD control. Does NOT run the command or close. */
  setHudValue(commandId: string, paramId: string, value: ParamValue) {
    const cmd = this.rootCommands.find((c) => c.id === commandId)
      ?? this.shapedRoot().find((c) => c.id === commandId);
    const spec = cmd?.params?.find((p) => p.id === paramId);
    if (!spec) return;
    this.hudValues[commandId] ??= {};
    this.hudValues[commandId][paramId] = coerce(spec, value);
    this.publish();
  }

  /** Apply a HUD block — runs the command with its live values, stays open. */
  async runHud(commandId: string) {
    const cmd = this.shapedRoot().find((c) => c.id === commandId);
    if (cmd?.run) await cmd.run(this.hudValues[commandId] ?? {});
  }

  /* ── Canvas surface ─────────────────────────────────────────────────── */

  sendChat(text: string) {
    const t = text.trim();
    if (!t) return;
    this.canvasMessages = [
      ...this.canvasMessages,
      { role: "user", text: t },
      { role: "ai", text: fakeReply(t) },
    ];
    this.publish();
  }

  placeNode(commandId: string) {
    const cmd = this.shapedRoot().find((c) => c.id === commandId);
    if (!cmd) return;
    this.canvasMessages = [
      ...this.canvasMessages,
      { role: "node", text: `${cmd.icon ?? "●"}  ${cmd.title}` },
    ];
    this.publish();
  }

  clearCanvas() {
    this.canvasMessages = [];
    this.buildRoot();
    this.publish();
  }

  /* ── Back ───────────────────────────────────────────────────────────── */

  back(): boolean {
    if (this.stack.length <= 1) return false;
    this.cancelInflight();
    this.stack.pop();
    this.generating = false;
    this.publish();
    return true;
  }

  /* ── Execution ──────────────────────────────────────────────────────── */

  private async runCommand(cmd: Command, args?: Record<string, ParamValue>) {
    if (cmd.run) await cmd.run(args);
    this.close();
  }

  private findCommand(id: string, scope: Command[]): Command | undefined {
    return scope.find((c) => c.id === id) ?? this.rootCommands.find((c) => c.id === id);
  }

  private cancelInflight() {
    if (this.inflight) {
      this.inflight.abort();
      this.inflight = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }
}

/* ── Pure helpers ─────────────────────────────────────────────────────── */

function browse(commands: Command[]): Candidate[] {
  return commands.map((cmd) => ({
    key: `browse:${cmd.id}`,
    lane: "literal" as const,
    title: cmd.title,
    subtitle: cmd.subtitle,
    icon: cmd.icon,
    score: 1,
    trust: cmd.group === "Danger" ? ("needs-confirm" as const) : ("trusted" as const),
    intent: cmd.children ? ("drill" as const) : cmd.params ? ("configure" as const) : ("run" as const),
    plan: { commandId: cmd.id },
  }));
}

function defaultValue(p: Param): ParamValue {
  switch (p.kind) {
    case "slider":
    case "counter":
      return p.default;
    case "toggle":
      return p.default;
    case "select":
      return p.default;
    case "text":
      return p.default ?? "";
  }
}

function nudge(p: Param, value: ParamValue, dir: 1 | -1): ParamValue {
  switch (p.kind) {
    case "slider":
      return clamp((value as number) + dir * p.step, p.min, p.max);
    case "counter":
      return clamp((value as number) + dir * p.step, p.min ?? -Infinity, p.max ?? Infinity);
    case "toggle":
      return dir > 0;
    case "select": {
      const i = p.options.findIndex((o) => o.value === value);
      const next = (i + dir + p.options.length) % p.options.length;
      return p.options[next].value;
    }
    case "text":
      return value;
  }
}

function coerce(p: Param, value: ParamValue): ParamValue {
  switch (p.kind) {
    case "slider":
      return clamp(Number(value), p.min, p.max);
    case "counter":
      return clamp(Number(value), p.min ?? -Infinity, p.max ?? Infinity);
    case "toggle":
      return Boolean(value);
    case "select":
      return p.options.some((o) => o.value === value) ? String(value) : p.default;
    case "text":
      return String(value);
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** A tiny canned "assistant" so the canvas chat feels alive without a backend. */
function fakeReply(prompt: string): string {
  const p = prompt.toLowerCase();
  if (/button|cta/.test(p)) return "Sketching a button: label, icon slot, 3 sizes, hover + pressed states. Drop it as a node to refine.";
  if (/color|palette|theme/.test(p)) return "Proposing a 5-step palette anchored on your accent. Want light + dark ramps?";
  if (/layout|grid|page/.test(p)) return "Blocking out a 12-col grid with a hero, content band, and footer. I can stress-test reflow.";
  if (/animat|motion|transition/.test(p)) return "Let's tune a spring — try the Motion Playground node to feel the curve.";
  return `Got it — "${prompt}". I'd prototype that as a small composable. Drop a command node and we iterate.`;
}
