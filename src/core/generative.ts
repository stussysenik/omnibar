/**
 * ─────────────────────────────────────────────────────────────────────────
 * GENERATIVE LANE  ·  src/core/generative.ts
 * ─────────────────────────────────────────────────────────────────────────
 *
 * The async, speculative half of the NLPCLI paradigm — modeled as an
 * AsyncIterable<Candidate> that yields as results arrive and honours an
 * AbortSignal so a new keystroke cancels stale work mid-stream. Here it is a
 * fake streaming model so the prototype runs with zero credentials; swapping in
 * a real LLM means replacing `fakeModelStream` with a provider fetch — the
 * lane's CONTRACT (yield Candidates, respect the signal) does not change.
 *
 * It only fires at the ROOT frame (depth 0). Once the user has drilled into a
 * nested group, the scope is small and deterministic, so spending model tokens
 * there would be wasteful.
 */
import type { Candidate, Resolver } from "./types.js";

export const generativeResolver: Resolver = {
  lane: "generative",
  async *resolve(query, ctx): AsyncIterable<Candidate> {
    const q = query.trim();
    if (q.length < 3 || ctx.depth > 0) return;

    for await (const proposal of fakeModelStream(q, ctx.signal)) {
      if (ctx.signal.aborted) return;
      yield {
        key: `gen:${proposal.id}`,
        lane: "generative",
        title: proposal.title,
        subtitle: proposal.subtitle,
        icon: proposal.icon ?? "✦",
        score: proposal.confidence,
        trust: proposal.destructive ? "blocked" : "needs-confirm",
        intent: "run",
        plan: { commandId: proposal.commandId, args: proposal.args },
        rationale: proposal.why,
      };
    }
  },
};

interface Proposal {
  id: string;
  commandId: string;
  args?: Record<string, string>;
  title: string;
  subtitle?: string;
  icon?: string;
  confidence: number;
  destructive?: boolean;
  why: string;
}

async function* fakeModelStream(
  query: string,
  signal: AbortSignal
): AsyncIterable<Proposal> {
  const proposals = synthesize(query);
  await sleep(420 + query.length * 8, signal);
  for (let i = 0; i < proposals.length; i++) {
    if (signal.aborted) return;
    yield proposals[i];
    await sleep(260, signal);
  }
}

function synthesize(query: string): Proposal[] {
  const q = query.toLowerCase();
  const out: Proposal[] = [];

  if (/dark|light|theme|night/.test(q)) {
    out.push({
      id: "theme",
      commandId: "appearance",
      title: "Open Appearance settings",
      subtitle: "Generative · interpreted your intent",
      icon: "🎨",
      confidence: 0.74,
      why: "query mentions theme/appearance",
    });
  }
  if (/delete|wipe|remove everything|clean/.test(q)) {
    out.push({
      id: "purge",
      commandId: "danger.deleteAll",
      title: "Delete all files in the workspace",
      subtitle: "Generative · destructive",
      icon: "🗑️",
      confidence: 0.66,
      destructive: true,
      why: "query implies bulk deletion — flagged for the safety gate",
    });
  }
  if (/^(call|email|buy|finish|send|ship|review)\b/.test(q)) {
    out.push({
      id: "todo",
      commandId: "reminder.create",
      args: { text: query, priority: "normal" },
      title: `Turn “${query}” into a reminder`,
      subtitle: "Generative · inferred a task",
      icon: "⏰",
      confidence: 0.7,
      why: "imperative verb suggests a task the user wants to capture",
    });
  }
  out.push({
    id: "ask",
    commandId: "nav.home",
    title: `Ask the assistant about “${truncate(query, 32)}”`,
    subtitle: "Generative · open-ended",
    icon: "✦",
    confidence: 0.45,
    why: "no confident structured action; offering conversational fallback",
  });
  return out;
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true }
    );
  });
}
