/**
 * ─────────────────────────────────────────────────────────────────────────
 * DETERMINISTIC LANES  ·  src/core/parser.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * The two synchronous, instant lanes. They paint on keystroke 0 with no network
 * round trip, so the user always sees useful results immediately; the async
 * generative lane then enriches the list as it streams.
 *
 * Lane 1 — LITERAL: fuzzy subsequence match over the current command scope.
 * Lane 2 — GRAMMAR: regex intent rules that extract structured args from natural
 *          language — the deterministic half of the NLPCLI paradigm.
 *
 * Both now also classify the INTENT of each candidate (run / drill / configure)
 * so the renderer can show the right affordance (→ to drill, sliders to
 * configure, ↵ to run) before the user commits.
 */
import type { Candidate, Command, Intent, Resolver } from "./types.js";

/** What will happen when the user activates this command. */
function intentOf(cmd: Command): Intent {
  if (cmd.children) return "drill";
  if (cmd.params && cmd.params.length > 0) return "configure";
  return "run";
}

/* ── Lane 1: literal fuzzy match ──────────────────────────────────────── */

export const literalResolver: Resolver = {
  lane: "literal",
  resolve(query, ctx): Candidate[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: Candidate[] = [];
    for (const cmd of ctx.commands) {
      const score = fuzzyScore(q, cmd);
      if (score > 0) {
        out.push({
          key: `literal:${cmd.id}`,
          lane: "literal",
          title: cmd.title,
          subtitle: cmd.subtitle,
          icon: cmd.icon,
          score,
          trust: cmd.group === "Danger" ? "needs-confirm" : "trusted",
          intent: intentOf(cmd),
          plan: { commandId: cmd.id },
          rationale: "exact/fuzzy match on a registered command",
        });
      }
    }
    return out;
  },
};

function fuzzyScore(q: string, cmd: Command): number {
  const haystacks = [cmd.title, ...(cmd.keywords ?? [])].map((s) =>
    s.toLowerCase()
  );
  let best = 0;
  for (const h of haystacks) {
    if (h.includes(q)) {
      best = Math.max(best, h.startsWith(q) ? 0.95 : 0.8);
      continue;
    }
    let qi = 0;
    for (let hi = 0; hi < h.length && qi < q.length; hi++) {
      if (h[hi] === q[qi]) qi++;
    }
    if (qi === q.length) best = Math.max(best, 0.55);
  }
  return best;
}

/* ── Lane 2: grammar / intent extraction ──────────────────────────────── */

interface GrammarRule {
  test: RegExp;
  build: (m: RegExpMatchArray) => {
    commandId: string;
    args: Record<string, string>;
    title: string;
    subtitle?: string;
    icon?: string;
  };
}

const RULES: GrammarRule[] = [
  {
    test: /^remind(?:\s+me)?\s+to\s+(.+?)(?:\s+at\s+(.+))?$/i,
    build: (m) => ({
      commandId: "reminder.create",
      args: { text: m[1].trim(), priority: "normal" },
      title: `Create reminder: “${m[1].trim()}”`,
      subtitle: m[2] ? `at ${m[2].trim()}` : "Reminders",
      icon: "⏰",
    }),
  },
  {
    test: /^(?:new|create)\s+file\s+(.+)$/i,
    build: (m) => ({
      commandId: "file.new",
      args: { name: m[1].trim() },
      title: `New file: ${m[1].trim()}`,
      subtitle: "Workspace",
      icon: "📄",
    }),
  },
  {
    test: /^commit\s+(.+)$/i,
    build: (m) => ({
      commandId: "git.commit",
      args: { message: m[1].trim() },
      title: `Commit: “${m[1].trim()}”`,
      subtitle: "Source Control",
      icon: "⎇",
    }),
  },
];

export const grammarResolver: Resolver = {
  lane: "grammar",
  resolve(query): Candidate[] {
    const q = query.trim();
    const out: Candidate[] = [];
    for (const rule of RULES) {
      const m = q.match(rule.test);
      if (!m) continue;
      const b = rule.build(m);
      out.push({
        key: `grammar:${b.commandId}`,
        lane: "grammar",
        title: b.title,
        subtitle: b.subtitle,
        icon: b.icon,
        score: 0.9,
        trust: "trusted",
        // Grammar already extracted the args, so it runs directly.
        intent: "run",
        plan: { commandId: b.commandId, args: b.args },
        rationale: "structured intent extracted by a grammar rule",
      });
    }
    return out;
  },
};
