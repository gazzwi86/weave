import { describe, expect, it, vi } from "vitest";

import { render, screen, fireEvent } from "@testing-library/react";

import { VersionTimeline, type PublishedVersion } from "./VersionTimeline";

const VERSIONS: readonly PublishedVersion[] = [
  {
    id: "v14",
    publishedAt: "2026-07-23 09:12",
    by: "Gareth Williams",
    latest: true,
    notes: "6 changes — loyalty task added.",
    diffVs: "v13",
    compliance: ["Rules pass (SHACL) · 3 warnings", "OWL consistent"],
  },
  {
    id: "v13",
    publishedAt: "2026-07-12 15:40",
    by: "Matty Young",
    notes: "11 changes — technology stratum mapped.",
  },
];

describe("VersionTimeline", () => {
  it("renders rows with latest badge, meta and compliance chips", () => {
    render(
      <VersionTimeline versions={VERSIONS} onDiff={vi.fn()} onViewOnCanvas={vi.fn()} />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("latest")).toBeTruthy();
    expect(screen.getByText("2026-07-23 09:12 · Gareth Williams")).toBeTruthy();
    expect(screen.getByText("Rules pass (SHACL) · 3 warnings")).toBeTruthy();
    // v13 has no diff target and no compliance chips.
    expect(screen.getAllByRole("button", { name: /Diff vs/ })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /View on canvas/ })).toHaveLength(2);
  });

  it("fires callbacks with the version id", () => {
    const onDiff = vi.fn();
    const onViewOnCanvas = vi.fn();
    render(
      <VersionTimeline
        versions={VERSIONS}
        onDiff={onDiff}
        onViewOnCanvas={onViewOnCanvas}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Diff vs v13/ }));
    expect(onDiff).toHaveBeenCalledWith("v14");
    const canvasButtons = screen.getAllByRole("button", { name: /View on canvas/ });
    fireEvent.click(canvasButtons[1]);
    expect(onViewOnCanvas).toHaveBeenCalledWith("v13");
  });
});
