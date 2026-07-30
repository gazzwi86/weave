-- Notification preference overrides (Settings → Notifications, .SPEC.md §10's
-- "no table anywhere" notifications gap — the FEED itself got a table in 0003;
-- per-member PREFERENCES did not, and SettingsNotificationsTemplate.tsx kept them
-- in local component state instead).
--
-- SPARSE ON PURPOSE: a row exists only where a member has flipped a toggle away
-- from its default. The default (on/off per preference id) is UI content, not
-- data — SettingsNotificationsTemplate.tsx's GROUPS table — so storing every
-- preference for every member would duplicate that table in SQL for no reason.
-- Absent row == "use the default", exactly the `on[row.id] ?? row.defaultOn`
-- fallback the template already had.
--
-- Keyed by user_id, not principal id — mirrors agent_token (0013): this is the
-- signed-in member managing their OWN setting, resolved the same way
-- listTokens(session.user.id) resolves the caller, not the principal/member join
-- the Members screen needs.
CREATE TABLE notification_preference (
  user_id  TEXT NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  pref_id  TEXT NOT NULL,
  enabled  BOOLEAN NOT NULL,
  PRIMARY KEY (user_id, pref_id)
);
