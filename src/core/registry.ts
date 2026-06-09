/**
 * ─────────────────────────────────────────────────────────────────────────
 * REGISTRY  ·  src/core/registry.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * A showcase command tree. Every shape the headless component supports is
 * represented here so the demo exercises the whole engine:
 *
 *   • leaf actions          → "Go Home"
 *   • parametric actions     → "Adjust Volume" (slider), "Zoom" (counter),
 *                              "Export…" (select + slider + toggle)
 *   • nested groups (depth)  → "Appearance" → "Theme" → Light/Dark/System
 *   • text-arg actions       → "Create File", "New Reminder"
 *   • destructive actions    → "Delete All" (exercises the safety gate)
 *
 * Note how declarative this is: a feature team contributes commands as DATA.
 * They never touch the palette's UI, keyboard handling, or state. That is the
 * "programming ability inside the dummy frontend" the brief asks for.
 */
import type { Command } from "./types.js";

export const COMMANDS: Command[] = [
  /* ── Parametric actions ──────────────────────────────────────────────── */
  {
    id: "audio.volume",
    title: "Adjust Volume",
    subtitle: "Audio",
    icon: "🔊",
    keywords: ["sound", "loud", "mute", "level"],
    group: "Parametric",
    params: [
      {
        kind: "slider",
        id: "level",
        label: "Volume",
        min: 0,
        max: 100,
        step: 5,
        default: 60,
        unit: "%",
      },
      { kind: "toggle", id: "mute", label: "Mute", default: false },
    ],
    run: (a) =>
      toast(a?.mute ? "Muted" : `Volume set to ${a?.level ?? 0}%`),
  },
  {
    id: "view.zoom",
    title: "Set Zoom Level",
    subtitle: "View",
    icon: "🔍",
    keywords: ["scale", "font size", "magnify", "bigger", "smaller"],
    group: "Parametric",
    params: [
      {
        kind: "counter",
        id: "zoom",
        label: "Zoom",
        min: 50,
        max: 300,
        step: 10,
        default: 100,
        unit: "%",
      },
    ],
    run: (a) => toast(`Zoom → ${a?.zoom ?? 100}%`),
  },
  {
    id: "file.export",
    title: "Export…",
    subtitle: "Multiple parameters",
    icon: "📤",
    keywords: ["save as", "download", "render", "output"],
    group: "Parametric",
    params: [
      {
        kind: "select",
        id: "format",
        label: "Format",
        options: [
          { value: "png", label: "PNG" },
          { value: "svg", label: "SVG" },
          { value: "pdf", label: "PDF" },
        ],
        default: "png",
      },
      {
        kind: "slider",
        id: "quality",
        label: "Quality",
        min: 1,
        max: 100,
        step: 1,
        default: 90,
        unit: "%",
        hint: "Higher quality means a larger file.",
      },
      {
        kind: "toggle",
        id: "transparent",
        label: "Transparent background",
        default: true,
      },
    ],
    run: (a) =>
      toast(
        `Exporting ${String(a?.format).toUpperCase()} @ ${a?.quality}%${
          a?.transparent ? " · transparent" : ""
        }`
      ),
  },

  /* ── Nested groups (arbitrary depth) ─────────────────────────────────── */
  {
    id: "appearance",
    title: "Appearance",
    subtitle: "Theme, density, accent",
    icon: "🎨",
    keywords: ["theme", "look", "style", "dark", "light"],
    group: "Groups",
    children: () => [
      {
        id: "appearance.theme",
        title: "Theme",
        subtitle: "Light · Dark · System",
        icon: "🌗",
        children: () => [
          {
            id: "theme.light",
            title: "Light",
            icon: "☀️",
            run: () => setTheme("light"),
          },
          {
            id: "theme.dark",
            title: "Dark",
            icon: "🌙",
            run: () => setTheme("dark"),
          },
          {
            id: "theme.system",
            title: "System",
            icon: "🖥️",
            run: () => setTheme("system"),
          },
        ],
      },
      {
        id: "appearance.density",
        title: "Density",
        subtitle: "Row spacing",
        icon: "↕️",
        params: [
          {
            kind: "select",
            id: "density",
            label: "Density",
            options: [
              { value: "compact", label: "Compact" },
              { value: "cozy", label: "Cozy" },
              { value: "comfortable", label: "Comfortable" },
            ],
            default: "cozy",
          },
        ],
        run: (a) => toast(`Density → ${a?.density}`),
      },
      {
        id: "appearance.accent",
        title: "Accent Color",
        icon: "🎯",
        params: [
          {
            kind: "select",
            id: "accent",
            label: "Accent",
            options: [
              { value: "indigo", label: "Indigo" },
              { value: "emerald", label: "Emerald" },
              { value: "rose", label: "Rose" },
              { value: "amber", label: "Amber" },
            ],
            default: "indigo",
          },
        ],
        run: (a) => setAccent(String(a?.accent ?? "indigo")),
      },
    ],
  },

  /* ── Text-arg + leaf actions ─────────────────────────────────────────── */
  {
    id: "reminder.create",
    title: "Create Reminder",
    subtitle: "Reminders",
    icon: "⏰",
    keywords: ["remind", "todo", "task", "alarm"],
    group: "Actions",
    params: [
      {
        kind: "text",
        id: "text",
        label: "What",
        placeholder: "e.g. ship the build",
      },
      {
        kind: "select",
        id: "priority",
        label: "Priority",
        options: [
          { value: "low", label: "Low" },
          { value: "normal", label: "Normal" },
          { value: "high", label: "High" },
        ],
        default: "normal",
      },
    ],
    run: (a) =>
      toast(`Reminder: “${a?.text || "untitled"}” · ${a?.priority}`),
  },
  {
    id: "file.new",
    title: "New File",
    subtitle: "Workspace",
    icon: "📄",
    keywords: ["create", "document", "blank"],
    group: "Actions",
    params: [
      {
        kind: "text",
        id: "name",
        label: "File name",
        placeholder: "untitled.md",
      },
    ],
    run: (a) => toast(`Created ${a?.name || "untitled"}`),
  },
  {
    id: "git.commit",
    title: "Commit Changes",
    subtitle: "Source Control",
    icon: "⎇",
    keywords: ["git", "save", "vcs"],
    group: "Actions",
    params: [
      {
        kind: "text",
        id: "message",
        label: "Message",
        placeholder: "fix: …",
      },
    ],
    run: (a) => toast(`Committed: ${a?.message || "wip"}`),
  },
  {
    id: "nav.home",
    title: "Go to Home",
    subtitle: "Navigation",
    icon: "🏠",
    keywords: ["dashboard", "start", "main"],
    group: "Navigation",
    run: () => toast("Navigated home"),
  },
  {
    id: "nav.settings",
    title: "Open Settings",
    subtitle: "Navigation",
    icon: "⚙️",
    keywords: ["preferences", "config", "options"],
    group: "Navigation",
    run: () => toast("Opened settings"),
  },

  /* ── Destructive (safety gate) ───────────────────────────────────────── */
  {
    id: "danger.deleteAll",
    title: "Delete All Files",
    subtitle: "Destructive",
    icon: "🗑️",
    keywords: ["remove", "wipe", "purge", "delete everything"],
    group: "Danger",
    run: () => toast("⚠️ (demo) would delete everything"),
  },
];

/* ── Side effects used by the demo commands ───────────────────────────── */

export function setTheme(mode: "light" | "dark" | "system") {
  const root = document.documentElement;
  const resolved =
    mode === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : mode;
  root.dataset.theme = resolved;
  toast(`Theme → ${mode}`);
}

export function setAccent(name: string) {
  document.documentElement.dataset.accent = name;
  toast(`Accent → ${name}`);
}

/** Lightweight toast so demo actions are visibly "executed". */
export function toast(message: string) {
  const el = document.createElement("div");
  el.className = "omni-toast";
  el.textContent = message;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("in"));
  setTimeout(() => {
    el.classList.remove("in");
    setTimeout(() => el.remove(), 300);
  }, 2200);
}
