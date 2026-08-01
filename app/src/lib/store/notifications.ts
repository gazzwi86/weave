/**
 * The notifications WRITE side (.SPEC.md's read side has been real since 0003/0017;
 * nothing ever created a row). `recordActivity` (./provenance.ts) is the model this
 * follows: a small helper the write paths that changed something call, once, after
 * their own write commits.
 *
 * THE TABLE HAS NO RECIPIENT COLUMN (0003) — `notification` is one shared, workspace-
 * wide feed; only READ-STATE is per member (`notification_read`, 0017). So "notify the
 * proposal author" cannot mean "address a row to them" — there is nowhere to put that.
 * It means: gate WHETHER the (shared) row gets created on the author's own preference
 * (`notification_preference`, 0015, keyed by `user_id`). A recipient who turned the
 * pref off does not cause the notification to exist at all, for anyone — the same
 * trade-off the schema already made for read-state ("one feed, personal only in how
 * it's read") extended one step further to "personal only in whether it's written".
 *
 * `recipientName` is a PRINCIPAL NAME — `proposal.author_id` / `sessionActor()`'s own
 * vocabulary (a display name, not an id: `scripts/seed.mjs` sets `author_id: p.owner`).
 * The preference table is keyed by Better Auth `user_id`, so this joins through
 * `principal.name` to find it; a name with no linked user (never signed in, or an
 * agent) has no override row and so no way to have turned anything off — the
 * notification is created, which is the same "absent means default-on" rule
 * `notification_preference` already applies to every row it has no override for.
 */
import { randomUUID } from "node:crypto";

import { getPool, type Executor } from "../db/pool";
import type { Notification } from "../schemas/notifications";

/** Everything `notification` (0003) needs beside its generated id. */
export interface NewNotification {
  category: Notification["category"];
  title: string;
  body: string;
  context: string;
  when: string;
  link: Notification["link"];
}

const PREF_SQL = `
  SELECT np.enabled
  FROM principal p
  JOIN notification_preference np ON np.user_id = p.user_id
  WHERE p.name = $1 AND np.pref_id = $2`;

const INSERT_SQL = `
  INSERT INTO notification
    (id, category, read, title, body, context, when_label, link_section, link_sub, link_tab)
  VALUES ($1, $2, false, $3, $4, $5, $6, $7, $8, $9)`;

/**
 * Creates one shared notification, unless `recipientName` has explicitly turned
 * `prefId` off. The caller decides `recipientName` — every write path here skips the
 * call entirely when the actor IS the recipient (no one needs telling about their own
 * action), so self-notification is a call site decision, not this function's.
 */
export async function createNotification(
  recipientName: string,
  prefId: string,
  input: NewNotification,
  x: Executor = getPool(),
): Promise<void> {
  const { rows } = await x.query<{ enabled: boolean }>(PREF_SQL, [recipientName, prefId]);
  if (rows.length > 0 && !rows[0].enabled) return;
  await insert(input, x);
}

const ANY_ENABLED_SQL = `
  SELECT 1 FROM notification_preference WHERE pref_id = $1 AND enabled LIMIT 1`;

/**
 * The same shared row, for an event that has NO recipient: an AI budget alert is
 * about the workspace, not about a person, so "notify the author" has nobody to
 * name. The pref is still what decides — the row exists if ANYONE turned `prefId`
 * on. Note the flipped default: `createNotification` treats an absent override as
 * ON, which is right for approvals, and wrong for budget alerts, whose toggle
 * ships OFF (SettingsNotificationsTemplate, `defaultOn: false`). Absent here means
 * nobody asked, so nothing is written.
 */
export async function createWorkspaceNotification(
  prefId: string,
  input: NewNotification,
  x: Executor = getPool(),
): Promise<void> {
  const { rows } = await x.query(ANY_ENABLED_SQL, [prefId]);
  if (rows.length === 0) return;
  await insert(input, x);
}

async function insert(input: NewNotification, x: Executor): Promise<void> {
  await x.query(INSERT_SQL, [
    `n-${randomUUID()}`,
    input.category,
    input.title,
    input.body,
    input.context,
    input.when,
    input.link.section,
    input.link.sub,
    input.link.tab ?? null,
  ]);
}
