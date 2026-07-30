-- Per-member notification read-state (.TASKS.md "Demo-local UI: wire to the BFF").
-- Before this, `/notifications` read-state and "Mark all read" were UI-local
-- (component state), so a reload restored every notification to unread.
--
-- `notification.read` (0003) stays: it is the SEEDED DEFAULT for a member who has
-- never touched the row. This table holds only the OVERRIDE, one row per member who
-- read it — existence, not a boolean, because the UI never offers un-reading a
-- notification (NotificationsPage.tsx has no such control), so the only write is
-- "insert if missing" and a boolean column would forever hold `true`.
--
-- Per member, not per workspace (the point of the exercise): a row keys on
-- `member_id`, so one person opening a notification does not mark it read for
-- anyone else. `read` in the API response is `notification.read OR EXISTS(...)`.
CREATE TABLE notification_read (
  notification_id TEXT NOT NULL REFERENCES notification (id) ON DELETE CASCADE,
  member_id        TEXT NOT NULL REFERENCES member (id) ON DELETE CASCADE,
  PRIMARY KEY (notification_id, member_id)
);
