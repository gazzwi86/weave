import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { aiConfigured, ConnectKeyNotice } from "./ConnectKeyNotice";

describe("aiConfigured", () => {
  it("is true only when a provider actually holds a working key", () => {
    expect(aiConfigured([{ name: "Anthropic", status: "connected" }])).toBe(true);
  });

  it("is false for a listed-but-unconfigured or rejected provider", () => {
    expect(aiConfigured([])).toBe(false);
    expect(aiConfigured([{ name: "OpenAI", status: "available" }])).toBe(false);
    expect(aiConfigured([{ name: "Anthropic", status: "invalid-key" }])).toBe(false);
    expect(
      aiConfigured([
        { name: "Anthropic", status: "invalid-key" },
        { name: "OpenAI", status: "available" },
      ]),
    ).toBe(false);
  });
});

describe("ConnectKeyNotice", () => {
  it("names the surface and says what still works without a key", () => {
    render(<ConnectKeyNotice surface="run interviews" />);
    expect(screen.getByText("Connect a model key to run interviews")).toBeTruthy();
    expect(screen.getByText(/writing proposals by hand all keep working/)).toBeTruthy();
    // No handler → no dead button.
    expect(screen.queryByRole("button")).toBeNull();
  });
});
