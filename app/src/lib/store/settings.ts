/**
 * The Settings slices that are pure operational config (0003): notifications,
 * integrations, models & AI. One query each, one page each — no shared "settings"
 * response, because the three pages render nothing in common.
 */
import { getPool, type Executor } from "../db/pool";
import type { IntegrationsResponse } from "../schemas/integrations";
import type { ModelsConfig } from "../schemas/models";
import type { NotificationsResponse } from "../schemas/notifications";

// `unread` is COUNT(*) FILTER over the very rows returned beside it — never a column
// and never a second statement (§4). `read` is per-member (migration 0015):
// `notification.read` is the seeded default, OVERRIDDEN when the caller's member id
// has a `notification_read` row — the join, not the base column, decides "unread"
// for the count too, so the bell, the flyout and this page can never disagree.
const NOTIFICATIONS_SQL = `
  SELECT jsonb_build_object(
    'items', COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', n.id, 'category', n.category,
      'read', n.read OR nr.notification_id IS NOT NULL,
      'title', n.title, 'body', n.body,
      'context', n.context, 'when', n.when_label,
      'link', jsonb_strip_nulls(jsonb_build_object(
                'section', n.link_section, 'sub', n.link_sub, 'tab', n.link_tab))
    )) ORDER BY n.id), '[]'::jsonb),
    'unread', count(*) FILTER (WHERE NOT (n.read OR nr.notification_id IS NOT NULL))
  ) AS slice
  FROM notification n
  LEFT JOIN notification_read nr
    ON nr.notification_id = n.id AND nr.member_id = $1`;

export async function notificationsSlice(
  memberId: string,
  x: Executor = getPool(),
): Promise<NotificationsResponse> {
  const { rows } = await x.query<{ slice: NotificationsResponse }>(NOTIFICATIONS_SQL, [
    memberId,
  ]);
  return rows[0].slice;
}

// `ON CONFLICT DO NOTHING`: a member reopening an already-read notification (or a
// retried request) is a no-op, not a constraint error — the state "read by this
// member" is idempotent by construction, so there is no separate Idempotency-Key
// path to wire (unlike PATCH /members/{id}, which has a real side effect to replay).
const MARK_READ_SQL = `
  INSERT INTO notification_read (notification_id, member_id)
  SELECT id, $2 FROM notification WHERE id = $1
  ON CONFLICT (notification_id, member_id) DO NOTHING
  RETURNING notification_id`;

/** PATCH /api/v1/notifications/\{id\} — false when no such notification exists. */
export async function markNotificationRead(
  id: string,
  memberId: string,
  x: Executor = getPool(),
): Promise<boolean> {
  const { rows } = await x.query<{ notification_id: string }>(MARK_READ_SQL, [
    id,
    memberId,
  ]);
  if (rows.length > 0) return true;
  const { rows: exists } = await x.query<{ id: string }>(
    "SELECT id FROM notification WHERE id = $1",
    [id],
  );
  return exists.length > 0;
}

// One INSERT covers every currently-unread notification for this member — the
// slice's own WHERE NOT read/EXISTS logic, reused so "unread" can never mean two
// different things between this write and the read above.
const MARK_ALL_READ_SQL = `
  INSERT INTO notification_read (notification_id, member_id)
  SELECT n.id, $1 FROM notification n
  LEFT JOIN notification_read nr
    ON nr.notification_id = n.id AND nr.member_id = $1
  WHERE NOT n.read AND nr.notification_id IS NULL
  ON CONFLICT (notification_id, member_id) DO NOTHING`;

/** POST /api/v1/notifications/read-all — returns the now-all-read slice. */
export async function markAllNotificationsRead(
  memberId: string,
  x: Executor = getPool(),
): Promise<NotificationsResponse> {
  await x.query(MARK_ALL_READ_SQL, [memberId]);
  return notificationsSlice(memberId, x);
}

const INTEGRATIONS_SQL = `
  SELECT jsonb_build_object(
    'integrations', COALESCE((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name', name, 'category', category, 'monogram', monogram, 'color', color,
        'status', status, 'lastSync', last_sync, 'host', host, 'description', description
      )) ORDER BY name) FROM integration), '[]'::jsonb),
    'ingestSources', COALESCE((
      SELECT jsonb_agg(name ORDER BY name) FROM ingest_source), '[]'::jsonb)
  ) AS slice`;

export async function integrationsSlice(
  x: Executor = getPool(),
): Promise<IntegrationsResponse> {
  const { rows } = await x.query<{ slice: IntegrationsResponse }>(INTEGRATIONS_SQL);
  return rows[0].slice;
}

// Budget is a singleton row by construction (0003), so `LIMIT 1` is a formality; the
// billing KPIs are SUMs the page takes over `usage30d`, not stored totals.
const MODELS_SQL = `
  SELECT jsonb_build_object(
    'providers', COALESCE((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name', name, 'status', status, 'latencyMs', latency_ms,
        'host', host, 'baseUrl', base_url
      )) ORDER BY name) FROM ai_provider), '[]'::jsonb),
    'tiers', (
      SELECT jsonb_object_agg(t.tier, jsonb_build_object(
        'selected', (SELECT o.model FROM model_tier_option o
                     WHERE o.tier = t.tier AND o.is_selected),
        'options', (SELECT jsonb_agg(o.model ORDER BY o.model) FROM model_tier_option o
                    WHERE o.tier = t.tier),
        'hint', t.hint
      )) FROM model_tier t),
    'budget', (
      SELECT jsonb_build_object(
        'monthlyCapUsd', monthly_cap_usd, 'spendUsd', spend_usd,
        'alertAtPct', alert_at_pct, 'hardStop', hard_stop, 'resetsOn', resets_on
      ) FROM ai_budget LIMIT 1),
    'usage30d', (
      SELECT jsonb_object_agg(dimension, rows) FROM (
        SELECT dimension, jsonb_agg(jsonb_build_object(
                 'group', group_name, 'tokens', tokens, 'runs', runs
               ) ORDER BY tokens DESC) AS rows
        FROM ai_usage GROUP BY dimension) d)
  ) AS slice`;

export async function modelsSlice(x: Executor = getPool()): Promise<ModelsConfig> {
  const { rows } = await x.query<{ slice: ModelsConfig }>(MODELS_SQL);
  return rows[0].slice;
}
