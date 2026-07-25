import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ClaimCard } from "./ClaimCard";

const baseProps = {
  text: "Par levels are reviewed monthly, and always after a menu change.",
  confidence: 95,
  technique: "Teach-back",
};

describe("ClaimCard", () => {
  it("quotes the claim and shows technique + confidence", () => {
    render(<ClaimCard {...baseProps} onSource={vi.fn()} />);
    expect(screen.getByText(/“Par levels are reviewed monthly/)).toBeTruthy();
    expect(screen.getByText("Teach-back")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("95");
  });

  it("fires onSource from the source-utterance link", () => {
    const onSource = vi.fn();
    render(<ClaimCard {...baseProps} onSource={onSource} />);
    fireEvent.click(screen.getByText("↳ source utterance"));
    expect(onSource).toHaveBeenCalledOnce();
  });

  it("renders the optional mutation chip slot", () => {
    render(
      <ClaimCard
        {...baseProps}
        onSource={vi.fn()}
        mutation={<span data-testid="mutation-chip">MOD</span>}
      />,
    );
    expect(screen.getByTestId("mutation-chip")).toBeTruthy();
  });
});
