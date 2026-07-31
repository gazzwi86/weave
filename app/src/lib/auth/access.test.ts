// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { can, ROLE_NAMES, routePermission, type Permission } from "./access";

/*
 * THE MATRIX, VERIFIED RATHER THAN ASSERTED.
 *
 * The table below is .SPEC.md §2's, transcribed by hand from the decision and NOT
 * derived from access.ts — deriving it would only prove the file equals itself. Every
 * capability is checked against every role, so a permission that quietly widens (a
 * capability moved to the wrong rank) fails here rather than in production.
 *
 * KEPT DELIBERATELY when access.ts collapsed to a rank on 2026-07-29. The rank can only
 * express "role >= N"; this table can express anything, so it is the one artefact that
 * can still DISAGREE with the implementation — and it is the spec to restore a real
 * capability matrix against when P5's agent principal makes the rank untenable. Do not
 * derive these expectations from RANK/MIN_RANK; that would delete the only check.
 */
const YES = true;
const NO = false;

/** capability → [owner, steward, contributor, reader] */
const MATRIX: [Permission, [boolean, boolean, boolean, boolean]][] = [
  // read graph, wiki, governance, audit, activity
  ["graph:read", [YES, YES, YES, YES]],
  ["wiki:read", [YES, YES, YES, YES]],
  ["governance:read", [YES, YES, YES, YES]],
  ["audit:read", [YES, YES, YES, YES]],
  ["glossary:read", [YES, YES, YES, YES]],
  ["interview:read", [YES, YES, YES, YES]],
  ["settings:read", [YES, YES, YES, YES]],
  // stage proposal changes, edit wiki, run interviews, create glossary terms
  ["graph:stage", [YES, YES, YES, NO]],
  ["wiki:edit", [YES, YES, YES, NO]],
  ["interview:run", [YES, YES, YES, NO]],
  ["glossary:create", [YES, YES, YES, NO]],
  // merge proposals, publish versions, edit SHACL shapes
  ["graph:merge", [YES, YES, NO, NO]],
  ["graph:publish", [YES, YES, NO, NO]],
  ["governance:shape", [YES, YES, NO, NO]],
  // manage members and roles, model keys, integrations
  ["member:update", [YES, NO, NO, NO]],
  ["member:create", [YES, NO, NO, NO]],
  ["member:delete", [YES, NO, NO, NO]],
  ["invitation:create", [YES, NO, NO, NO]],
  ["invitation:cancel", [YES, NO, NO, NO]],
  ["settings:manage", [YES, NO, NO, NO]],
  ["organization:update", [YES, NO, NO, NO]],
];

const COLUMNS = ["owner", "steward", "contributor", "reader"] as const;

describe("the role matrix", () => {
  it("has exactly the four decided roles", () => {
    expect(new Set(ROLE_NAMES)).toEqual(new Set(COLUMNS));
  });

  it.each(MATRIX)("%s", (permission, expected) => {
    expect(COLUMNS.map((role) => can(role, permission))).toEqual(expected);
  });

  it("grants both roles of a comma-separated value — the bootstrap grant", () => {
    // "owner,steward" is one column in `member`, and it is how the first sign-up holds
    // Owner AND Steward. Steward alone cannot manage members; Owner alone can merge.
    expect(can("owner,steward", "graph:merge")).toBe(true);
    expect(can("owner,steward", "member:update")).toBe(true);
    expect(can("steward", "member:update")).toBe(false);
    expect(can("owner", "graph:merge")).toBe(true);
  });

  it("refuses no role, an unknown role and a blank one", () => {
    expect(can(null, "graph:read")).toBe(false);
    expect(can("emperor", "graph:read")).toBe(false);
    expect(can("", "graph:read")).toBe(false);
  });
});

describe("routePermission", () => {
  it.each([
    ["GET", "/api/v1/proposals", null],
    ["HEAD", "/api/v1/members", null],
    ["POST", "/api/v1/glossary/terms", "glossary:create"],
    ["PATCH", "/api/v1/glossary/terms/batch-brew", "glossary:create"],
    ["DELETE", "/api/v1/glossary/terms/batch-brew", "glossary:create"],
    ["POST", "/api/v1/proposals/menu/changes", "graph:stage"],
    ["POST", "/api/v1/proposals/menu/merge", "graph:merge"],
    ["POST", "/api/v1/query", "graph:read"],
    ["PATCH", "/api/v1/members/liam", "member:update"],
    ["POST", "/api/v1/members/invite", "invitation:create"],
    ["DELETE", "/api/v1/members/invitations/inv-1", "invitation:cancel"],
  ])("%s %s → %s", (method, pathname, expected) => {
    expect(routePermission(method, pathname)).toBe(expected);
  });

  it("denies a mutating route it does not describe", () => {
    expect(routePermission("DELETE", "/api/v1/proposals/menu")).toBe("unmapped");
    expect(routePermission("POST", "/api/v1/something-new")).toBe("unmapped");
  });
});

/*
 * THE CHECK THAT CANNOT BE FORGOTTEN.
 *
 * `withChaos` runs the permission check for every route, but it can only check what the
 * table describes — and an unmapped mutation is refused, so a missing row is a broken
 * feature rather than an open door. This walks the real route tree and fails if any
 * exported non-GET handler has no permission, which turns "someone remembers" into a
 * red test the moment the route file is written.
 */
const V1 = path.join(process.cwd(), "src/app/api/v1");

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return routeFiles(path.join(dir, e.name));
    return e.name === "route.ts" ? [path.join(dir, e.name)] : [];
  });
}

/** `.../proposals/[id]/merge/route.ts` → `/api/v1/proposals/x/merge` */
const urlPathOf = (file: string): string =>
  path
    .dirname(path.relative(V1, file))
    .split(path.sep)
    .filter((segment) => segment !== "" && segment !== ".")
    .map((segment) => (segment.startsWith("[") ? "x" : segment))
    .reduce((acc, segment) => `${acc}/${segment}`, "/api/v1");

describe("every mutating /api/v1 route is mapped", () => {
  const mutations = routeFiles(V1).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    return [
      ...source.matchAll(/^export (?:const|async function) (POST|PATCH|PUT|DELETE)/gm),
    ].map((m) => [urlPathOf(file), m[1]] as const);
  });

  it("found the mutating routes at all", () => {
    // A guard on the guard: a refactor that renames route.ts or changes the export
    // style would otherwise make this suite pass by checking nothing.
    expect(mutations.length).toBeGreaterThanOrEqual(5);
  });

  it.each(mutations)("%s %s", (pathname, method) => {
    expect(routePermission(method, pathname)).not.toBe("unmapped");
  });
});
