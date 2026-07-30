import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { KpiRow } from "./KpiRow";
import { StatCard } from "./StatCard";

describe("StatCard", () => {
  it("renders value, label and native title explainer", () => {
    render(
      <StatCard
        value="18"
        label="active rules (shapes)"
        title="One machine-checked rule."
      />,
    );
    expect(screen.getByText("18")).toBeTruthy();
    expect(screen.getByTitle("One machine-checked rule.")).toBeTruthy();
  });

  it.each([
    ["bad", "text-danger"],
    ["warn", "text-warn"],
    ["ok", "text-success"],
  ] as const)("accent %s colors the value", (accent, cls) => {
    render(<StatCard value="3" label="violations" accent={accent} />);
    expect(screen.getByText("3").className).toContain(cls);
  });

  it("renders the optional sublabel", () => {
    render(
      <StatCard
        value="61 · 87"
        label="human · AI"
        sublabel="(prov:Person / prov:SoftwareAgent)"
      />,
    );
    expect(screen.getByText("(prov:Person / prov:SoftwareAgent)")).toBeTruthy();
  });
});

describe("KpiRow", () => {
  it("lays out the requested column count", () => {
    const { container } = render(
      <KpiRow columns={4}>
        <StatCard value="1" label="a" />
      </KpiRow>,
    );
    expect((container.firstChild as HTMLElement).style.gridTemplateColumns).toBe(
      "repeat(4, minmax(0, 1fr))",
    );
  });
});
