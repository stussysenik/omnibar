/**
 * ─────────────────────────────────────────────────────────────────────────
 * MODES  ·  src/core/modes.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * The five lenses on the bridge. Each is a pure transform over the SAME command
 * registry plus a choice of surface. Read these as design statements: a mode is
 * an opinion about what matters right now.
 *
 *   ⚡ SaaS         — list   — ship product actions fast
 *   🖥 Desktop      — list   — your machine, one keystroke away
 *   🧪 Experimental — list   — AI experiments & visual prototypes
 *   🎛 Control      — hud    — tune everything, live
 *   🖊 Canvas       — canvas — chat it into being
 *
 * Note how `shape` is where SHOW + ORDER + ENABLE all happen. Filtering a group
 * out disables it; reordering groups sets priority; that is the whole content
 * model. Nothing about the renderer leaks in here.
 */
import type { Command, Mode } from "./types.js";
import { toast } from "./registry.js";

/** Pull commands by group, in the given group order (drops everything else). */
function byGroups(commands: Command[], groups: string[]): Command[] {
  return groups.flatMap((g) => commands.filter((c) => c.group === g));
}

/* A couple of Experimental-only commands so that mode feels distinct — quick
   visual-prototyping experiments rather than CRUD actions. */
const EXPERIMENTS: Command[] = [
  {
    id: "exp.particles",
    title: "Particle Field",
    subtitle: "Spawn an ambient particle layer",
    icon: "✦",
    group: "Experiments",
    params: [
      { kind: "slider", id: "count", label: "Particles", min: 10, max: 400, step: 10, default: 120 },
      { kind: "slider", id: "speed", label: "Speed", min: 1, max: 10, step: 1, default: 4 },
    ],
    run: (a) => toast(`✦ ${a?.count} particles @ speed ${a?.speed}`),
  },
  {
    id: "exp.grid",
    title: "Layout Stress Test",
    subtitle: "Generate N cards to test reflow",
    icon: "▦",
    group: "Experiments",
    params: [
      { kind: "counter", id: "cards", label: "Cards", min: 1, max: 200, step: 1, default: 24 },
      {
        kind: "select",
        id: "shape",
        label: "Shape",
        options: [
          { value: "grid", label: "Grid" },
          { value: "masonry", label: "Masonry" },
          { value: "spiral", label: "Spiral" },
        ],
        default: "grid",
      },
    ],
    run: (a) => toast(`▦ ${a?.cards} cards · ${a?.shape}`),
  },
  {
    id: "exp.motion",
    title: "Motion Playground",
    subtitle: "Tune an easing curve in real time",
    icon: "〰",
    group: "Experiments",
    params: [
      { kind: "slider", id: "stiffness", label: "Stiffness", min: 1, max: 100, step: 1, default: 40 },
      { kind: "slider", id: "damping", label: "Damping", min: 1, max: 50, step: 1, default: 12 },
    ],
    run: (a) => toast(`〰 spring(${a?.stiffness}, ${a?.damping})`),
  },
];

export const MODES: Mode[] = [
  {
    id: "saas",
    label: "SaaS",
    icon: "ph-lightning",
    blurb: "Ship product actions fast.",
    surface: "list",
    shape: (c) => byGroups(c, ["Actions", "Parametric", "Groups", "Navigation"]),
  },
  {
    id: "desktop",
    label: "Desktop",
    icon: "ph-desktop",
    blurb: "Your machine, one keystroke away.",
    surface: "list",
    // Launcher feel: navigation + system first, danger demoted to the bottom.
    shape: (c) => byGroups(c, ["Navigation", "Groups", "Parametric", "Actions", "Danger"]),
  },
  {
    id: "experimental",
    label: "Experimental",
    icon: "ph-flask",
    blurb: "AI experiments & visual prototypes.",
    surface: "list",
    shape: (c) => [...EXPERIMENTS, ...byGroups(c, ["Parametric", "Groups"])],
  },
  {
    id: "control",
    label: "Control",
    icon: "ph-gauge",
    blurb: "Tune everything, live.",
    surface: "hud",
    // Only parametric commands belong on a control surface.
    shape: (c) =>
      [...EXPERIMENTS, ...c].filter((x) => x.params && x.params.length > 0),
  },
  {
    id: "canvas",
    label: "Canvas",
    icon: "ph-pen-nib",
    blurb: "Chat it into being.",
    surface: "canvas",
    // Everything is reachable as a node you can drop onto the board.
    shape: (c) => [...c, ...EXPERIMENTS],
  },
];

export const DEFAULT_MODE = "saas";
