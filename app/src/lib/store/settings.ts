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
// and never a second statement (§4).
const NOTIFICATIONS_SQL = `
  SELECT jsonb_build_object(
    'items', COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', id, 'category', category, 'read', read, 'title', title, 'body', body,
      'context', context, 'when', when_label,
      'link', jsonb_strip_nulls(jsonb_build_object(
                'section', link_section, 'sub', link_sub, 'tab', link_tab))
    )) ORDER BY id), '[]'::jsonb),
    'unread', count(*) FILTER (WHERE NOT read)
  ) AS slice
  FROM notification`;

export async function notificationsSlice(
  x: Executor = getPool(),
): Promise<NotificationsResponse> {
  const { rows } = await x.query<{ slice: NotificationsResponse }>(NOTIFICATIONS_SQL);
  return rows[0].slice;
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
