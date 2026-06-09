/**
 * ─────────────────────────────────────────────────────────────────────────
 * THE EVALUATOR  ·  src/core/evaluator.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * This is the heart of the "re-solve". Three lanes — literal, grammar,
 * generative — race and stream candidates at different times and with different
 * trustworthiness. Left alone that produces a flickering, untrustworthy,
 * possibly DANGEROUS list. The evaluator is the single chokepoint every
 * candidate flows through before it can be shown or run. It does four jobs:
 *
 *   1. DEDUPE   — collapse candidates that resolve to the same action+args, so
 *                 a generative "switch to dark mode" doesn't sit next to the
 *                 literal "Toggle Dark Mode".
 *   2. CALIBRATE— recompute score on a common axis. A lane's self-reported
 *                 confidence is just an input; deterministic lanes get a
 *                 reliability prior so a fuzzy match outranks a 0.7 hallucination.
 *   3. GATE     — enforce safety. Destructive generative actions are downgraded
 *                 to needs-confirm or blocked. This is where you stop a model
 *                 from one-shotting "delete everything".
 *   4. ORDER    — produce a STABLE sort. Ties break by a fixed key, not by
 *                 arrival time, so streaming inserts don't reshuffle the list
 *                 under the user's cursor (the #1 cause of mis-clicks).
 *
 * Because every candidate is the same shape regardless of origin, this stays a
 * pure function: (Candidate[]) => Candidate[]. Easy to test, easy to port.
 */
import type { Candidate, Lane } from "./types.js";

/** Per-lane reliability prior. Deterministic lanes are trusted more. */
const LANE_PRIOR: Record<Lane, number> = {
  literal: 1.0,
  grammar: 1.0,
  generative: 0.82, // discount the model's self-confidence
};

export function evaluate(raw: Candidate[]): Candidate[] {
  // 1 + 2: dedupe by action identity, keeping the best-calibrated instance.
  const byAction = new Map<string, Candidate>();
  for (const c of raw) {
    const calibrated = calibrate(c);
    const id = actionIdentity(calibrated);
    const existing = byAction.get(id);
    if (!existing || calibrated.score > existing.score) {
      // Prefer the deterministic provenance when scores are close, but keep
      // the higher score. Merge rationale so the "why" inspector shows both.
      byAction.set(id, mergeProvenance(existing, calibrated));
    }
  }

  // 3: safety gate.
  const gated = [...byAction.values()].map(gate);

  // 4: stable ordering. Sort by score desc, then by a deterministic tiebreak
  // (lane priority, then key) so equal-score rows never swap as more stream in.
  return gated.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const lp = LANE_RANK[a.lane] - LANE_RANK[b.lane];
    if (lp !== 0) return lp;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

/** Recompute score onto a common axis using the lane reliability prior. */
function calibrate(c: Candidate): Candidate {
  const score = clamp01(c.score * LANE_PRIOR[c.lane]);
  return score === c.score ? c : { ...c, score };
}

/**
 * Two candidates are "the same action" if they target the same command with
 * the same meaningful args. This is what lets a generative proposal and a
 * literal command collapse into one row.
 */
function actionIdentity(c: Candidate): string {
  const args = c.plan.args ? JSON.stringify(c.plan.args) : "";
  return `${c.plan.commandId}|${args}`;
}

function mergeProvenance(
  prev: Candidate | undefined,
  next: Candidate
): Candidate {
  if (!prev) return next;
  // Keep the higher-scoring row's display, but if a deterministic lane and a
  // generative lane agree, that AGREEMENT is signal — nudge the score up.
  const agreement =
    prev.lane !== next.lane &&
    (prev.lane === "generative" || next.lane === "generative")
      ? 0.05
      : 0;
  return {
    ...next,
    score: clamp01(next.score + agreement),
    rationale: [next.rationale, prev.rationale]
      .filter(Boolean)
      .join(" · "),
  };
}

/**
 * The safety gate. Today a simple rule: anything flagged destructive can never
 * be "trusted" — it must at least require confirmation. In production this is
 * where you'd run policy checks, allow-lists, or a verifier model. The key
 * design property: NOTHING reaches the executor without passing through here.
 */
function gate(c: Candidate): Candidate {
  const destructive = isDestructive(c);
  if (destructive && c.trust === "trusted") {
    return { ...c, trust: "needs-confirm" };
  }
  // A generative action with low calibrated score AND destructive intent gets
  // hard-blocked from one-tap execution.
  if (destructive && c.lane === "generative" && c.score < 0.7) {
    return { ...c, trust: "blocked" };
  }
  return c;
}

function isDestructive(c: Candidate): boolean {
  return (
    c.trust === "blocked" ||
    /delete|wipe|purge|remove all|reset/i.test(c.title) ||
    c.plan.commandId === "danger.deleteAll"
  );
}

const LANE_RANK: Record<Lane, number> = {
  literal: 0,
  grammar: 1,
  generative: 2,
};

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
