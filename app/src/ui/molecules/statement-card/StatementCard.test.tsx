import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StatementCard } from "./StatementCard";
import type { StatementCardProps } from "./StatementCard";

const setup = (props: Partial<StatementCardProps> = {}) => {
  const onOpenShape = vi.fn();
  const onCompile = vi.fn();
  render(
    <StatementCard
      name="PAN masking"
      document="PCI-DSS SAQ-A"
      section="§3.4"
      quote="The PAN MUST be rendered unreadable anywhere it is stored or displayed."
      rfc="MUST"
      enforcedBy="CardDataShape"
      onOpenShape={onOpenShape}
      onCompile={onCompile}
      {...props}
    />,
  );
  return { onOpenShape, onCompile };
};

describe("StatementCard", () => {
  it("renders the quote with its provenance line and doc chip", () => {
    setup();
    expect(screen.getByText(/rendered unreadable/)).not.toBeNull();
    expect(
      screen.getByText("prov:wasQuotedFrom · PCI-DSS SAQ-A §3.4 · dcterms:source"),
    ).not.toBeNull();
    expect(screen.getAllByText("PCI-DSS SAQ-A").length).toBeGreaterThan(0);
  });

  it("styles the RFC-2119 badge by level", () => {
    setup();
    expect(screen.getByText("MUST").className).toContain("text-danger");
  });

  it("links to the enforcing shape when compiled", () => {
    const { onOpenShape } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Enforced by CardDataShape/ }));
    expect(onOpenShape).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Recorded only/)).toBeNull();
  });

  it("shows recorded-only with the compile action when no shape enforces it", () => {
    const { onCompile } = setup({ enforcedBy: undefined, rfc: "SHOULD" });
    expect(screen.getByText("Recorded only — not machine-checked")).not.toBeNull();
    expect(screen.getByText("SHOULD").className).toContain("text-warn");
    fireEvent.click(screen.getByRole("button", { name: /Compile to rule with AI/ }));
    expect(onCompile).toHaveBeenCalledTimes(1);
  });

  it("omits the compile button when no handler is given", () => {
    setup({ enforcedBy: undefined, onCompile: undefined });
    expect(screen.queryByRole("button", { name: /Compile/ })).toBeNull();
  });
});
