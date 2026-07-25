import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageHeader } from "./PageHeader";

describe("PageHeader", () => {
  it("renders eyebrow, h1 title, sub and actions", () => {
    render(
      <PageHeader
        eyebrow="Constitution"
        title="Types"
        sub="31 framework types across four strata."
        actions={<button type="button">New extension kind</button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Types" })).toBeTruthy();
    expect(screen.getByText("Constitution")).toBeTruthy();
    expect(screen.getByText(/four strata/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "New extension kind" })).toBeTruthy();
  });

  it("renders the tooltip slot inside the heading", () => {
    render(<PageHeader title="Ask" tooltip={<span data-testid="tip">?</span>} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.contains(screen.getByTestId("tip"))).toBe(true);
  });

  it("omits optional parts cleanly", () => {
    render(<PageHeader title="Ask" />);
    expect(screen.getByRole("heading", { level: 1, name: "Ask" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
