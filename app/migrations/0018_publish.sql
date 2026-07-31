-- Publish support (Versions & changes GAP close, 2026-07-31): `POST /api/v1/versions`
-- mints a real model_version row instead of the page-local "published" overlay it
-- replaces. `release_note` is the one column publish adds — the required note the
-- publish drawer already collected and threw away. NULL for every seeded version:
-- those keep their AUTHORED diff (version_diff/version_diff_line, migrations/0003's
-- own ponytail note) as their release text; a version this route creates has no such
-- authored diff, so its note lives here instead.
ALTER TABLE model_version ADD COLUMN release_note TEXT;
