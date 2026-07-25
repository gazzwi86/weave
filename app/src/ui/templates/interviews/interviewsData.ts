import type { InterviewRequest } from "@/lib/schemas/interviews";

export type InterviewGoal = InterviewRequest["goal"];

/**
 * Elicitation design content lifted verbatim from refit-mock.html
 * (`IV_GOALS` + the technique explainer tips). This is UI copy — the goal →
 * technique matching table from the elicitation research — not display data;
 * interview records themselves come from `/api/v1/interviews`.
 */
export interface GoalConfig {
  label: string;
  tech: readonly [string, string];
}

export const GOALS: Record<InterviewGoal, GoalConfig> = {
  "new-domain": {
    label: "New domain mapping",
    tech: ["Scenario walkthrough", "Laddering"],
  },
  process: {
    label: "Process detail",
    tech: ["Scenario walkthrough", "Critical incident"],
  },
  rationale: { label: "Rationale", tech: ["5 Whys", "Laddering"] },
  risks: { label: "Risks & constraints", tech: ["Pre-mortem", "Critical incident"] },
  glossary: { label: "Glossary & naming", tech: ["20 questions", "Card sort"] },
  validation: { label: "Validation", tech: ["Teach-back", "Card sort"] },
};

export interface TechniqueTip {
  summary: string;
  how?: string;
}

export const TECHNIQUES: Record<string, TechniqueTip> = {
  Laddering: {
    summary:
      "“Why does that matter?” climbs from a concrete fact up to the goal behind it; “can you give an example?” climbs back down. The best route to taxonomy branches and rationale.",
    how: "The AI keeps each ladder to 2–3 rungs, then switches thread to avoid interrogation fatigue.",
  },
  "Scenario walkthrough": {
    summary:
      "The SME walks through a specific recent instance of the process — never the general case — step by step from its trigger. The AI probes each step: who, what system, what can go wrong.",
    how: "Steps map straight onto process entities and their links.",
  },
  "Critical incident": {
    summary:
      "“Tell me about a time it went wrong or was unusually hard.” Real incidents surface the tacit judgement, cues and exceptions the official process leaves out.",
  },
  "Pre-mortem": {
    summary:
      "“It’s 12 months on and this has failed badly — tell the story of why.” Assumed failure licenses candour; each cause is probed into a risk or constraint candidate.",
  },
  "20 questions": {
    summary:
      "A Socratic game mode for definitions — the AI narrows a concept through yes/no questions until the boundaries are sharp. Engaging, best kept short.",
  },
  "Card sort": {
    summary:
      "The AI lists existing terms and asks the SME to group and name them, then probes the odd ones out — validates categories and surfaces disputed groupings.",
  },
  "Teach-back": {
    summary:
      "The AI plays back what it thinks it learned and the SME red-pens it. Confirmed items get high confidence.",
    how: "Every session closes with one — it doubles as consent about what was captured.",
  },
  "5 Whys": {
    summary:
      "Five successive whys against one fact or failure — the quick, causal variant of laddering. Capped early and varied in phrasing so it never feels like an interrogation.",
  },
  Delphi: {
    summary:
      "Each SME answers separately, then sees the anonymised group view and their own delta (“others say 2 days, you said 5 — why?”).",
    how: "Conflicting claims stay staged until the round converges — or the dispute is recorded as such.",
  },
};

/** The hybrid session's technique beats (W5 = C: technique skeleton + free probing). */
export const SESSION_BEATS = [
  "Consent",
  "Concrete anchor",
  "Laddering loop",
  "Teach-back",
] as const;

/** Canned teach-back close the demo session's AI sends after the SME's answer. */
export const TEACHBACK_REPLY =
  "Good — that closes the ladder. <b>Teach-back time.</b> Here’s what I think I learned: 1) counts before knife work, because prep follows the sheet’s 48-hour demand, not memory; 2) batches deliberately small — the second batch is made only if the first sells; 3) unwritten rule: over ~$50 of product or anything allergen-related escalates to Rod. <b>What did I get wrong?</b>";
