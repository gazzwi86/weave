import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SideCard } from "./SideCard";

describe("SideCard", () => {
  it("renders the uppercase title and body", () => {
    render(<SideCard title="Model health">rows here</SideCard>);
    expect(screen.getByRole("heading", { level: 2, name: "Model health" })).toBeTruthy();
    expect(screen.getByText("rows here")).toBeTruthy();
  });

  it("renders header icon and right-aligned actions", () => {
    render(
      <SideCard
        title="Goals"
        icon="target"
        actions={<button type="button">+ New goal</button>}
      >
        body
      </SideCard>,
    );
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading.querySelector("svg")).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ New goal" })).toBeTruthy();
  });
});
