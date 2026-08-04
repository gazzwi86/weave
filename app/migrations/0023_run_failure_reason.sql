-- 'degraded' used to mean one thing: no model key connected. Since the AI layer
-- moved to tier-driven multi-provider routing (0021/0022) it means five things —
-- a timeout, a tier no connected provider serves, empty model output, a budget
-- hard stop, or genuinely no provider connected — and the two templates that
-- read `status` hardcoded the oldest of those five as if it were the only one.
-- THE LAW: that hardcoded copy is deleted in the same change as this column
-- (src/ui/templates/insights/InsightsTemplate.tsx,
-- src/ui/templates/overview/OverviewTemplate.tsx).
--
-- The job handlers already catch the real error and had nowhere to put it
-- (src/lib/insights/job.ts, src/lib/drift/job.ts). This gives them one: NULLABLE
-- because every run before this migration finished degraded with no reason on
-- record, and NULL is that "not captured" state rather than a placeholder string.
--
-- One column name for both tables on purpose — same lifecycle, same meaning,
-- same 'done'/'degraded' status column they sit beside (0014, 0016).
ALTER TABLE insight_run ADD COLUMN failure_reason TEXT;
ALTER TABLE drift_run ADD COLUMN failure_reason TEXT;
