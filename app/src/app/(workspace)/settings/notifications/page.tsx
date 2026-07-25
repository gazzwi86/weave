"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Notifications. Preference toggles are UI-local demo state (no
 * prefs endpoint) — the template owns the save-on-click toast pattern,
 * including the standing revert-error demo.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { SettingsNotificationsTemplate } from "@ui/templates/settings/SettingsNotificationsTemplate";

export default function SettingsNotificationsRoute() {
  return <SettingsNotificationsTemplate />;
}
