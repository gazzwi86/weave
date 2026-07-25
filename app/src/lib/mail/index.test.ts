// @vitest-environment node
/* eslint-disable sonarjs/no-clear-text-protocols -- exercising SMTP_URL's real
   scheme (matches docker-compose.yml's smtp://mailpit:1025), not a security bug */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMailMock = vi.fn().mockResolvedValue(undefined);
interface TransportOptions {
  url?: string;
  connectionTimeout?: number;
  greetingTimeout?: number;
  dnsTimeout?: number;
}
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- typed for call-arg inference only
const createTransportMock = vi.fn((options: string | TransportOptions) => ({
  sendMail: sendMailMock,
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: createTransportMock },
}));

describe("sendMail", () => {
  const original = process.env.SMTP_URL;

  beforeEach(() => {
    vi.resetModules();
    sendMailMock.mockClear();
    createTransportMock.mockClear();
  });

  afterEach(() => {
    if (original === undefined) delete process.env.SMTP_URL;
    else process.env.SMTP_URL = original;
  });

  it("rejects with MailNotConfiguredError when SMTP_URL is unset", async () => {
    delete process.env.SMTP_URL;
    const { sendMail, MailNotConfiguredError } = await import("./index");
    await expect(
      sendMail({ to: "a@b.com", from: "c@d.com", subject: "hi", text: "hello" }),
    ).rejects.toBeInstanceOf(MailNotConfiguredError);
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it("builds a transport from SMTP_URL and sends through it", async () => {
    process.env.SMTP_URL = "smtp://mailpit:1025";
    const { sendMail } = await import("./index");
    const input = { to: "a@b.com", from: "c@d.com", subject: "hi", text: "hello" };
    await sendMail(input);
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: "smtp://mailpit:1025" }),
    );
    expect(sendMailMock).toHaveBeenCalledWith(input);
  });

  it("bounds connection/greeting/DNS timeouts so an unreachable host fails fast", async () => {
    process.env.SMTP_URL = "smtp://mailpit:1025";
    const { sendMail } = await import("./index");
    await sendMail({ to: "a@b.com", from: "c@d.com", subject: "hi", text: "hello" });
    const [[arg]] = createTransportMock.mock.calls;
    if (typeof arg !== "object") throw new Error("expected an options object");
    const options = arg;
    // Nodemailer's own defaults (2 min connect, 30s greeting/DNS) are the exact
    // hang this guards against — assert real bounded numbers, not just presence.
    expect(options.connectionTimeout).toBeGreaterThan(0);
    expect(options.connectionTimeout).toBeLessThan(120_000);
    expect(options.greetingTimeout).toBeGreaterThan(0);
    expect(options.greetingTimeout).toBeLessThan(30_000);
    expect(options.dnsTimeout).toBeGreaterThan(0);
    expect(options.dnsTimeout).toBeLessThan(30_000);
  });

  it("reuses the transport across calls (lazy singleton)", async () => {
    process.env.SMTP_URL = "smtp://mailpit:1025";
    const { sendMail } = await import("./index");
    const input = { to: "a@b.com", from: "c@d.com", subject: "hi", text: "hello" };
    await sendMail(input);
    await sendMail(input);
    expect(createTransportMock).toHaveBeenCalledTimes(1);
  });
});
