"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → General. Workspace identity is config, not derived data — the
 * BFF has no workspace endpoint, so the values live here until one lands
 * (they match the mock and the copy used across the data set).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { SettingsGeneralTemplate } from "@ui/templates/settings/SettingsGeneralTemplate";

export default function SettingsGeneralRoute() {
  return (
    <SettingsGeneralTemplate
      workspace={{
        name: "Bellbird Coffee",
        description: "Specialty coffee & kitchen — three sites across Melbourne, AU.",
        region: "Australia (ap-southeast-2)",
      }}
      onSave={() => {
        // ponytail: no workspace endpoint yet — the template toasts; wire a
        // PATCH here when the BFF grows one.
      }}
    />
  );
}
