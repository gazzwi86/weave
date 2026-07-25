/**
 * In-memory data layer for the mock BFF. The JSON under src/data is the single
 * source of truth (extracted from refit-mock.html); every dataset is validated
 * against its zod schema at module load, so a bad extraction fails loudly.
 *
 * Mutations (POST term, POST proposal change, PATCH member) write to these
 * module-level copies — per-process, reset on server restart. Real persistence
 * belongs to the future Resources tier (see .SPEC.md).
 *
 * `db.*` below is the validation boundary — parsed once here, never re-parsed
 * on output. Routes spread the parsed objects straight into responses, so any
 * NEW OPTIONAL field added to a schema/JSON flows to the UI for free with no
 * route changes. A new REQUIRED field is not free: it needs every data file
 * updated too, or parse() below throws at boot.
 */
import activityJson from "../../data/activity.json";
import governanceJson from "../../data/governance.json";
import graphJson from "../../data/graph.json";
import integrationsJson from "../../data/integrations.json";
import interviewsJson from "../../data/interviews.json";
import membersJson from "../../data/members.json";
import modelsJson from "../../data/models.json";
import notificationsJson from "../../data/notifications.json";
import proposalsJson from "../../data/proposals.json";
import termsJson from "../../data/terms.json";
import wikiJson from "../../data/wiki.json";
import { z } from "zod";

import { ActivitySchema, ProvAgentSchema } from "../schemas/activity";
import { GovDocumentSchema, RuleSchema, StatementSchema } from "../schemas/governance";
import { GraphSchema } from "../schemas/graph";
import { IntegrationSchema } from "../schemas/integrations";
import { InterviewsResponseSchema } from "../schemas/interviews";
import { MemberSchema } from "../schemas/members";
import { ModelsConfigSchema } from "../schemas/models";
import { NotificationSchema } from "../schemas/notifications";
import { ProposalSchema, TripleDiffSchema } from "../schemas/proposals";
import { TermSchema } from "../schemas/terms";
import { WikiPageSchema, WikiPageTypeSchema } from "../schemas/wiki";

export const db = {
  graph: GraphSchema.parse(graphJson),
  terms: z.array(TermSchema).parse(termsJson),
  proposals: z
    .object({
      proposals: z.array(ProposalSchema),
      tripleDiffs: z.record(z.string(), TripleDiffSchema),
    })
    .parse(proposalsJson),
  governance: z
    .object({
      documents: z.array(GovDocumentSchema),
      statements: z.array(StatementSchema),
      rules: z.array(RuleSchema),
    })
    .parse(governanceJson),
  activity: z
    .object({
      agents: z.record(z.string(), ProvAgentSchema),
      log: z.array(ActivitySchema),
    })
    .parse(activityJson),
  notifications: z.array(NotificationSchema).parse(notificationsJson),
  members: z.array(MemberSchema).parse(membersJson),
  integrations: z
    .object({
      integrations: z.array(IntegrationSchema),
      ingestSources: z.array(z.string()),
    })
    .parse(integrationsJson),
  models: ModelsConfigSchema.parse(modelsJson),
  interviews: InterviewsResponseSchema.parse(interviewsJson),
  wiki: z
    .object({
      types: z.array(WikiPageTypeSchema),
      sections: z.record(z.string(), z.string()),
      pages: z.array(WikiPageSchema),
    })
    .parse(wikiJson),
};

/** Canonical SHACL numbers — always derived from the rules, never stored. */
export function shaclCounts(): { violations: number; warnings: number } {
  const count = (sev: "violation" | "warning"): number =>
    db.governance.rules.reduce(
      (n, r) => n + (r.severity === sev ? r.fails.length : 0),
      0,
    );
  return { violations: count("violation"), warnings: count("warning") };
}
