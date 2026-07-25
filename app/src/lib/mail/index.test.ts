// @vitest-environment node
/* eslint-disable sonarjs/no-clear-text-protocols -- exercising SMTP_URL's real
   scheme (matches docker-compose.yml's smtp://mailpit:1025), not a security bug */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMailMock = vi.fn().mockResolvedValue(undefined);
const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));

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
    expect(createTransportMock).toHaveBeenCalledWith("smtp://mailpit:1025");
    expect(sendMailMock).toHaveBeenCalledWith(input);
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
