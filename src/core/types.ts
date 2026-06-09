/**
 * ─────────────────────────────────────────────────────────────────────────
 * THE CONTRACT  ·  src/core/types.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * This file is the entire public surface of the headless component. Everything
 * a host needs to drive the palette — and everything a renderer needs to draw
 * it — is expressed here, with ZERO references to the DOM, a framework, or a
 * network client. That is the whole product: a portable "programming surface"
 * for actions. Port these types to Kotlin/Swift/Nim and the behaviour ports
 * with them.
 *
 * The system answers three questions, and the types are organised around them:
 *
 *   1. WHAT can the user do?          → Command (now with depth + parameters)
 *   2. WHAT did the engine resolve?   → Candidate (the lane-agnostic result)
 *   3. WHERE is the user right now?    → Frame / PaletteState (the nav stack)
 */

/* ═════════════════════════════════════════════════════════════════════════
   1 · PARAMETERS — the "programming ability" inside the palette
   ═════════════════════════════════════════════════════════════════════════
   A command is no longer just "a button that runs". It can declare typed
   PARAMETERS that the user adjusts inline — a slider, a stepper, a toggle, a
   choice, a text field. The headless core owns the value model, the bounds,
   the stepping math, and the keyboard semantics. A renderer only has to draw
   a control and forward "nudge up / nudge down / set" intents. This is what
   makes the palette parametric for any context. */

export type ParamValue = number | boolean | string;

interface ParamBase {
  /** Stable key used in the assembled args object passed to run(). */
  id: string;
  label: string;
  /** Optional helper text shown under the control. */
  hint?: string;
}

/** A bounded continuous-ish number you drag or arrow through. */
export interface SliderParam extends ParamBase {
  kind: "slider";
  min: number;
  max: number;
  step: number;
  default: number;
  /** e.g. "%", "px", "ms" — display only. */
  unit?: string;
}

/** An integer you nudge up/down. Like a slider but discrete + unbounded-ish. */
export interface CounterParam extends ParamBase {
  kind: "counter";
  min?: number;
  max?: number;
  step: number;
  default: number;
  unit?: string;
}

/** A boolean. */
export interface ToggleParam extends ParamBase {
  kind: "toggle";
  default: boolean;
}

/** A one-of-N choice rendered as a segmented control / chips. */
export interface SelectParam extends ParamBase {
  kind: "select";
  options: { value: string; label: string }[];
  default: string;
}

/** Free text, edited via the main input while focused. */
export interface TextParam extends ParamBase {
  kind: "text";
  placeholder?: string;
  default?: string;
}

export type Param =
  | SliderParam
  | CounterParam
  | ToggleParam
  | SelectParam
  | TextParam;

/** A param paired with its current working value — what a renderer draws. */
export interface ParamView {
  spec: Param;
  value: ParamValue;
}

/* ═════════════════════════════════════════════════════════════════════════
   2 · COMMANDS — actions, groups, and parametric actions
   ═════════════════════════════════════════════════════════════════════════ */

export interface Command {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
  keywords?: string[];
  group?: string;

  /**
   * DEPTH. If present, selecting this command does not run it — it pushes a new
   * frame containing these children, letting the palette nest to ANY depth
   * (a child can itself have children). Lazy + async-friendly so deep trees and
   * remote data both work.
   */
  children?: () => Command[] | Promise<Command[]>;

  /**
   * PARAMETERS. If present, selecting this command opens a parameter frame; the
   * user adjusts the controls and then commits, at which point run() receives
   * the assembled args keyed by Param.id.
   */
  params?: Param[];

  /** The side effect. Optional for pure "group" commands. */
  run?: (args?: Record<string, ParamValue>) => Promise<void> | void;
}

/* ═════════════════════════════════════════════════════════════════════════
   3 · CANDIDATES — the lane-agnostic result equalizer
   ═════════════════════════════════════════════════════════════════════════ */

export type Lane = "literal" | "grammar" | "generative";
export type Trust = "trusted" | "needs-confirm" | "blocked";

/** What activating a candidate will DO — decided by the engine, shown as hint. */
export type Intent = "run" | "drill" | "configure";

export interface Candidate {
  key: string;
  lane: Lane;
  title: string;
  subtitle?: string;
  icon?: string;
  score: number;
  trust: Trust;
  intent: Intent;
  plan: ActionPlan;
  rationale?: string;
}

export interface ActionPlan {
  commandId: string;
  args?: Record<string, ParamValue>;
}

/* ═════════════════════════════════════════════════════════════════════════
   4 · NAVIGATION + STATE — where the user is, as plain data
   ═════════════════════════════════════════════════════════════════════════ */

export type Phase = "idle" | "open" | "resolving" | "settled" | "executing";

/* ═════════════════════════════════════════════════════════════════════════
   4b · MODES — the "bridge" that re-lenses everything
   ═════════════════════════════════════════════════════════════════════════
   A mode is a CONTEXT. The same kernel + the same command registry, viewed
   through a different lens. A mode decides three things the brief calls out —
   what you SHOW, in what ORDER, and what you ENABLE (via `shape`) — and which
   SURFACE renders it. Switching modes never reloads anything; it just re-shapes
   the live state. This is why the top row is a "bridge": it is the one control
   that transforms the entire experience beneath it. */

export type Surface = "list" | "hud" | "canvas";

export interface Mode {
  id: string;
  label: string;
  /** Phosphor icon class, e.g. "ph-gauge". */
  icon: string;
  /** One-line statement of intent shown under the bridge. */
  blurb: string;
  surface: Surface;
  /** Re-shape the root command set: filter (enable), reorder (priority). */
  shape: (commands: Command[]) => Command[];
}

/** A render-ready projection of a mode for the bridge UI. */
export interface ModeView {
  id: string;
  label: string;
  icon: string;
  blurb: string;
  active: boolean;
}

/** One always-visible control block on the HUD surface. */
export interface HudBlock {
  commandId: string;
  title: string;
  icon?: string;
  params: ParamView[];
}

/** One message on the canvas/chat surface. */
export interface CanvasMessage {
  role: "user" | "ai" | "node";
  text: string;
}

/** Each frame is one level of the navigation stack. */
export interface Frame {
  kind: "list" | "params";
  title: string;
  /** The command scope searched at this level (list frames). */
  commands?: Command[];
  /** The command being configured (params frames). */
  command?: Command;
  /** Working parameter values (params frames). */
  values?: Record<string, ParamValue>;
  query: string;
  selected: number;
}

/**
 * The full observable snapshot. A renderer is a pure function of this object —
 * it computes nothing itself. Two different renderers (the palette and the live
 * inspector on the showcase page) subscribe to the SAME state, which is the
 * clearest possible proof that the component is genuinely headless.
 */
export interface PaletteState {
  phase: Phase;
  /** Frame kind of the current stack top. */
  mode: "list" | "params";
  /** Titles of the current stack, root → current. Drives the breadcrumb. */
  breadcrumb: string[];
  query: string;
  /** Populated in list mode. */
  candidates: Candidate[];
  /** Populated in params mode. */
  params: ParamView[];
  /** Assembled args so far (params mode) — also great for the showcase. */
  values: Record<string, ParamValue>;
  selected: number;
  generating: boolean;

  /* ── Mode / bridge ──────────────────────────────────────────────────── */
  /** The full bridge of modes. */
  modes: ModeView[];
  /** Active mode id. */
  modeId: string;
  /** Surface the active mode renders into at the root frame. */
  surface: Surface;
  /** Populated when surface === "hud". */
  hud: HudBlock[];
  /** Populated when surface === "canvas". */
  canvas: CanvasMessage[];
}

/* ═════════════════════════════════════════════════════════════════════════
   5 · RESOLVERS — the three NLPCLI lanes
   ═════════════════════════════════════════════════════════════════════════ */

export interface Resolver {
  lane: Lane;
  resolve(
    query: string,
    ctx: ResolveContext
  ): AsyncIterable<Candidate> | Candidate[];
}

export interface ResolveContext {
  commands: Command[];
  signal: AbortSignal;
  /** Depth of the current frame; lanes may behave differently when nested. */
  depth: number;
}
