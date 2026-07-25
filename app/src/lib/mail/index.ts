/**
 * Outbound email — nodemailer over a generic SMTP transport (.SPEC.md §7/§8).
 * Mailpit locally, Resend in cloud, anything else for self-hosters: the whole
 * point is `SMTP_URL` is the only knob, so no provider SDK gets integrated here.
 *
 * The transport is created lazily from `SMTP_URL` on first send, not at import
 * time — importing this module must never crash app boot when the env var is
 * unset (e.g. during build, or a deployment that hasn't configured email yet).
 * If `SMTP_URL` is missing when `sendMail` is actually called, it rejects with
 * a `MailNotConfiguredError` instead of throwing at import/module-init time.
 */
import nodemailer, { type Transporter } from "nodemailer";

export class MailNotConfiguredError extends Error {
  constructor() {
    super("SMTP_URL is not set — email is not configured");
    this.name = "MailNotConfiguredError";
  }
}

export interface SendMailInput {
  to: string;
  from: string;
  subject: string;
  text: string;
  html?: string;
}

let transport: Transporter | undefined;

function getTransport(): Transporter {
  const url = process.env.SMTP_URL;
  if (!url) throw new MailNotConfiguredError();
  // sonarjs flags any nodemailer.createTransport call — transport security
  // here is whatever scheme SMTP_URL carries (smtp:// for local Mailpit,
  // smtps:// in cloud), which is the whole point of a generic SMTP transport.
  //
  // Explicit timeouts, not nodemailer's defaults: an unreachable host (SMTP_URL
  // pointing at a stopped/black-holed container, e.g. `mailpit` down) otherwise
  // hangs on connectionTimeout's 2-minute default before sendMail ever rejects.
  // The caller (auth/index.ts's `deliver`) never awaits this, so during that
  // 2-minute window a failed send looks indistinguishable from a successful one:
  // no message arrives and nothing is logged yet, only *eventually*. Bounding it
  // to 10s makes a broken SMTP host fail — and get logged — fast.
  // ponytail: one fixed 10s figure, not env-configurable. Ceiling: a real host
  // that's merely slow (not down) past 10s now errors where it used to succeed.
  // Upgrade path: promote to an SMTP_TIMEOUT_MS env var if that ever bites.
  // eslint-disable-next-line sonarjs/no-clear-text-protocols
  transport ??= nodemailer.createTransport({
    url,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    dnsTimeout: 10_000,
  });
  return transport;
}

// ponytail: sendMail awaits nodemailer's send in-request — no queue, no
// retry beyond what nodemailer itself does, no template engine. Ceiling: a
// slow/down SMTP host blocks the caller, and a failed send is just lost.
// Upgrade path: route through pg-boss once it lands (P3+) instead of
// calling sendMail directly from request handlers.
export async function sendMail(input: SendMailInput): Promise<void> {
  await getTransport().sendMail(input);
}
