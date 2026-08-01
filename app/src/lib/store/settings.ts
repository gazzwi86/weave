/**
 * The Settings slices that are pure operational config (0003): notifications,
 * integrations, models & AI, plus workspace identity (organization, 0002) and
 * per-member notification preferences (0015). One query each, one page each — no
 * shared "settings" response, because the pages render nothing in common.
 */
import { getPool, type Executor } from "../db/pool";
import type { IntegrationsResponse } from "../schemas/integrations";
import type {
  ModelsConfig,
  SetBudgetRequest,
  SetPricesRequest,
  SetTiersRequest,
} from "../schemas/models";
import type { NotificationsResponse } from "../schemas/notifications";
import type { NotificationPreferences } from "../schemas/notification-preferences";
import type { Workspace } from "../schemas/workspace";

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
//
// Spend and the usage rollups are DERIVED from the `ai_call` ledger (0022) —
// there is no stored total left to disagree with them. Spend is the calendar
// month (the real period; `resets_on` used to be a label with no period behind
// it, so it is derived here too), the rollups are the trailing 30 days.
const MODELS_SQL = `
  SELECT jsonb_build_object(
    'providers', COALESCE((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name', name, 'status', status, 'latencyMs', latency_ms,
        'host', host, 'baseUrl', base_url
      )) ORDER BY name) FROM ai_provider), '[]'::jsonb),
    'tiers', (
      -- Options are the union of connected providers' catalogues (0021): the
      -- same list serves both tiers, and an empty union is '[]', the honest
      -- "nothing connected offers a model yet" state.
      SELECT jsonb_object_agg(t.tier, jsonb_build_object(
        'selected', t.selected,
        'options', COALESCE((
          SELECT jsonb_agg(DISTINCT m.model)
          FROM provider_model m JOIN ai_provider p ON p.name = m.provider
          WHERE p.status = 'connected'), '[]'::jsonb),
        'hint', t.hint
      )) FROM model_tier t),
    'prices', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'provider', m.provider, 'model', m.model,
        'inputUsdPerMTok', m.input_usd_per_mtok,
        'outputUsdPerMTok', m.output_usd_per_mtok
      ) ORDER BY m.provider, m.model)
      FROM provider_model m JOIN ai_provider p ON p.name = m.provider
      WHERE p.status = 'connected'), '[]'::jsonb),
    'budget', (
      SELECT jsonb_build_object(
        'enabled', enabled, 'monthlyCapUsd', monthly_cap_usd,
        'spendUsd', (SELECT ROUND(COALESCE(SUM(cost_usd), 0), 2)
                     FROM ai_call WHERE at >= date_trunc('month', now())),
        'alertAtPct', alert_at_pct, 'hardStop', hard_stop,
        'resetsOn', to_char(date_trunc('month', now()) + interval '1 month', 'FMMon FMDD')
      ) FROM ai_budget LIMIT 1),
    -- An empty ledger must still answer with all three keys, so the empty
    -- object is the base and the aggregate merges over it.
    'usage30d', jsonb_build_object('model', '[]'::jsonb, 'provider', '[]'::jsonb,
                                   'tier', '[]'::jsonb) || COALESCE((
      SELECT jsonb_object_agg(dimension, rows) FROM (
        SELECT dimension, jsonb_agg(jsonb_build_object(
                 'group', g, 'tokens', tokens, 'runs', runs
               ) ORDER BY tokens DESC) AS rows
        FROM (
          SELECT 'model' AS dimension, model AS g,
                 SUM(input_tokens + output_tokens)::bigint AS tokens, count(*)::int AS runs
          FROM ai_call WHERE at >= now() - interval '30 days' GROUP BY model
          UNION ALL
          SELECT 'provider', provider,
                 SUM(input_tokens + output_tokens)::bigint, count(*)::int
          FROM ai_call WHERE at >= now() - interval '30 days' GROUP BY provider
          UNION ALL
          SELECT 'tier', tier,
                 SUM(input_tokens + output_tokens)::bigint, count(*)::int
          FROM ai_call WHERE at >= now() - interval '30 days' GROUP BY tier
        ) u GROUP BY dimension) d), '{}'::jsonb)
  ) AS slice`;

export async function modelsSlice(x: Executor = getPool()): Promise<ModelsConfig> {
  const { rows } = await x.query<{ slice: ModelsConfig }>(MODELS_SQL);
  return rows[0].slice;
}

// "selected is one of the options" is validated here rather than by constraint
// (0021): options are the live union of connected providers' catalogues.
const OFFERED_SQL = `
  SELECT model FROM provider_model m JOIN ai_provider p ON p.name = m.provider
  WHERE p.status = 'connected' AND m.model = ANY($1)`;

/** Persists the tier pickers; returns the first unoffered model, or null on success. */
export async function setModelTiers(
  next: SetTiersRequest,
  x: Executor = getPool(),
): Promise<string | null> {
  const wanted = [next.high, next.fast];
  const { rows } = await x.query<{ model: string }>(OFFERED_SQL, [wanted]);
  const offered = new Set(rows.map((r) => r.model));
  const unknown = wanted.find((m) => !offered.has(m));
  if (unknown !== undefined) return unknown;
  await x.query(`UPDATE model_tier SET selected = $1 WHERE tier = 'high'`, [next.high]);
  await x.query(`UPDATE model_tier SET selected = $1 WHERE tier = 'fast'`, [next.fast]);
  return null;
}

const SET_BUDGET_SQL = `
  UPDATE ai_budget SET enabled = $1, monthly_cap_usd = $2, alert_at_pct = $3, hard_stop = $4`;

/** Persists the budget POLICY. Spend is derived and has nothing to save (0022). */
export async function setBudget(
  next: SetBudgetRequest,
  x: Executor = getPool(),
): Promise<void> {
  await x.query(SET_BUDGET_SQL, [
    next.enabled,
    next.monthlyCapUsd,
    next.alertAtPct,
    next.hardStop,
  ]);
}

// Only a catalogued model can be priced — a price for a model no provider
// offers would be a row nothing could ever join to. Rows that match nothing are
// silently skipped rather than inserted, which is what makes this safe to call
// with the whole table the UI happened to be showing.
const SET_PRICE_SQL = `
  UPDATE provider_model SET input_usd_per_mtok = $3, output_usd_per_mtok = $4
  WHERE provider = $1 AND model = $2`;

/** Persists per-model prices; NULL means unpriced, and unpriced means free. */
export async function setModelPrices(
  next: SetPricesRequest,
  x: Executor = getPool(),
): Promise<void> {
  for (const p of next.prices) {
    await x.query(SET_PRICE_SQL, [
      p.provider,
      p.model,
      p.inputUsdPerMTok,
      p.outputUsdPerMTok,
    ]);
  }
}

// ── workspace (Settings → General) ──────────────────────────────────────────

/*
 * One organization per deployment (§7 "Tenancy" — see auth/bootstrap.ts), so
 * `ORDER BY "createdAt" LIMIT 1` is a formality, not a real disambiguation: there
 * is only ever one row once the bootstrap hook has run, which it must have for
 * any /api/v1 route to be reachable (every route requires a session, and a
 * session implies a completed sign-up).
 *
 * `description` is not a Better Auth column — it lives in `metadata` (TEXT,
 * CLI-generated, free-form), the same column Better Auth ships for exactly this
 * rather than a hand-added migration on a table 0002's own header says to
 * regenerate, not patch.
 */
interface OrganizationMetadata {
  description?: string;
}

const WORKSPACE_SQL = `
  SELECT name, metadata FROM organization ORDER BY "createdAt" LIMIT 1`;

export async function workspaceSlice(x: Executor = getPool()): Promise<Workspace> {
  const result = await x.query<{ name: string; metadata: string | null }>(WORKSPACE_SQL);
  if (result.rowCount === 0) {
    throw new Error("no organization row — the bootstrap hook has not run yet");
  }
  const row = result.rows[0];
  const meta =
    row.metadata === null ? {} : (JSON.parse(row.metadata) as OrganizationMetadata);
  return {
    name: row.name,
    description: meta.description ?? "",
  };
}

const UPDATE_WORKSPACE_SQL = `
  UPDATE organization SET name = $1, metadata = $2
  WHERE id = (SELECT id FROM organization ORDER BY "createdAt" LIMIT 1)`;

export async function updateWorkspace(
  next: Workspace,
  x: Executor = getPool(),
): Promise<Workspace> {
  const metadata: OrganizationMetadata = {
    description: next.description,
  };
  await x.query(UPDATE_WORKSPACE_SQL, [next.name, JSON.stringify(metadata)]);
  return next;
}

// ── notification preferences (Settings → Notifications) ────────────────────

/*
 * Sparse: only overrides are stored (0015). `jsonb_object_agg` over zero rows is
 * NULL, not `{}` — COALESCE the way every other slice in this file already does
 * for its empty-array case.
 */
const NOTIFICATION_PREFS_SQL = `
  SELECT COALESCE(jsonb_object_agg(pref_id, enabled), '{}'::jsonb) AS prefs
  FROM notification_preference WHERE user_id = $1`;

export async function notificationPreferencesSlice(
  userId: string,
  x: Executor = getPool(),
): Promise<NotificationPreferences> {
  const { rows } = await x.query<{ prefs: NotificationPreferences }>(
    NOTIFICATION_PREFS_SQL,
    [userId],
  );
  return rows[0].prefs;
}

const UPSERT_NOTIFICATION_PREF_SQL = `
  INSERT INTO notification_preference (user_id, pref_id, enabled) VALUES ($1, $2, $3)
  ON CONFLICT (user_id, pref_id) DO UPDATE SET enabled = EXCLUDED.enabled`;

/** Upserts one toggle for `userId`, then returns the caller's full preference map. */
export async function setNotificationPreference(
  userId: string,
  prefId: string,
  enabled: boolean,
  x: Executor = getPool(),
): Promise<NotificationPreferences> {
  await x.query(UPSERT_NOTIFICATION_PREF_SQL, [userId, prefId, enabled]);
  return notificationPreferencesSlice(userId, x);
}
