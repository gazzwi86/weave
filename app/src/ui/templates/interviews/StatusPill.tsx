import { Pill } from "@ui/atoms/Pill";
import type { PillVariant } from "@ui/atoms/Pill";

import type { InterviewRequest } from "@/lib/schemas/interviews";

/** Interview status → the mock's `.status-pill` treatments + explainer titles. */
type Status = InterviewRequest["status"];

const VARIANT: Record<Status, PillVariant> = {
  draft: "unconfirmed",
  sent: "open",
  "in progress": "draft",
  complete: "published",
};

const TITLE: Record<Status, string> = {
  draft: "Still being written — the SMEs haven’t been asked yet.",
  sent: "The SMEs have been notified — the session opens when they start.",
  "in progress": "A session is live — the transcript grows as they talk.",
  complete: "Sessions done — claims extracted and ready to send to a proposal.",
};

export function StatusPill({ status }: Readonly<{ status: Status }>) {
  return (
    <Pill variant={VARIANT[status]} title={TITLE[status]}>
      {status}
    </Pill>
  );
}
