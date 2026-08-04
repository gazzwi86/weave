/**
 * The store: one purpose-built query per page need (decided 2026-07-25).
 *
 * Every BFF route imports from this barrel and nothing else — there is no generic
 * repository, no entity CRUD and no same-shaped object of promises to reach into.
 * A slice returns exactly what its route renders, which is what keeps the §8
 * vertical-slice contract and the SQL in one place instead of one shape mutating to
 * serve two pages.
 *
 * Postgres is the only state. Nothing here has an in-memory fallback: without
 * DATABASE_URL the pool refuses to open and the route fails loudly, because a mock
 * that looks like a database is worse than no database (.TASKS.md item 1).
 *
 * Unit tests run with no database at all and swap this module for
 * `app/test/store-fixture.ts` (see `vitest.config.ts`); the SQL underneath is
 * covered by `pnpm e2e` against the live stack.
 */
export { activityPage, type ActivityFilter } from "./activity";
export { bindCode } from "./bindCode";
export {
  confirmTerm,
  createTerm,
  deleteTerm,
  entityIrisFor,
  findTerm,
  glossarySlice,
  updateTerm,
} from "./glossary";
export {
  commitRule,
  createStatement,
  deleteStatement,
  governanceSlice,
  provenanceForAxiom,
  retireRule,
  updateStatement,
  type AxiomProvenance,
  type ShaclResults,
  type ShaclValidator,
} from "./governance";
export { entitiesPage, entityDetail, exploreSlice, loadGraph } from "./graph";
export { interviewsSlice } from "./interviews";
export { findMember, listMembers, setMemberRole } from "./members";
export {
  operationPolicies,
  operationPolicy,
  type OperationPolicyRow,
} from "./operationPolicy";
export {
  addProposalChange,
  autoAttachProposal,
  createProposal,
  findProposal,
  proposalsSlice,
  reviewNotification,
  setChangeStatus,
} from "./proposals";
export { createNotification, type NewNotification } from "./notifications";
export {
  blockingViolations,
  mergeNotification,
  mergeProposal,
  type MergeResult,
} from "./merge";
export { projectProvenance, recordActivity, PROV_GRAPH } from "./provenance";
export {
  integrationsSlice,
  markAllNotificationsRead,
  markNotificationRead,
  modelsSlice,
  notificationPreferencesSlice,
  setBudget,
  setModelPrices,
  setModelTiers,
  notificationsSlice,
  setNotificationPreference,
  updateWorkspace,
  workspaceSlice,
} from "./settings";
export {
  createType,
  deleteType,
  extendType,
  typeById,
  updateType,
  type DeleteTypeResolution,
} from "./types";
export { publishNotification, publishVersion } from "./versions";
export { wikiList, wikiPage } from "./wiki";
