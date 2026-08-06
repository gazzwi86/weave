"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Billing: same models-config slice as Models & AI — KPIs are
 * derived in the template from the usage rows and this month's spend (one
 * source of truth, never hardcoded). No cap here (0029): it never fired.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsBillingTemplate } from "@ui/templates/settings/SettingsBillingTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ModelsConfig } from "@/lib/schemas/models";

export default function SettingsBillingRoute() {
  const query = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });

  if (query.isPending) return <LoadingPane label="Loading billing" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const { spendUsd, usage30d } = query.data.data;
  return <SettingsBillingTemplate spendUsd={spendUsd} usage30d={usage30d} />;
}
