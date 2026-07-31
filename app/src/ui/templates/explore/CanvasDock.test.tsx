import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ExploreVersion } from "./types";

import { CanvasDock, type CanvasDockProps } from "./CanvasDock";

/**
 * CanvasDock — the tab stack (Layers/Overlays/Versions) plus the single open
 * panel. Covers all three panel bodies, their toggles, and the optional
 * navigate-out buttons that only render when the container wires them.
 */

const BASE: CanvasDockProps = {
  openPanel: null,
  onTogglePanel: vi.fn(),
  govOn: false,
  govCount: 3,
  onToggleGov: vi.fn(),
  impactOn: false,
  onToggleImpact: vi.fn(),
  versions: [],
};

const VERSIONS: ExploreVersion[] = [
  { id: "v3", publishedAt: "30 Jul", by: "Aroha", current: true },
  { id: "v2", publishedAt: "20 Jul", by: "Kai", current: false },
];

describe("CanvasDock", () => {
  it("shows no panel body when nothing is open", () => {
    render(<CanvasDock {...BASE} />);
    expect(screen.queryByText("Model layers")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Overlays" })).toBeNull();
    expect(screen.queryByText("Model versions")).toBeNull();
  });

  it("clicking a tab reports that tab id to the container", () => {
    const onTogglePanel = vi.fn();
    render(<CanvasDock {...BASE} onTogglePanel={onTogglePanel} />);
    fireEvent.click(screen.getByText("Layers"));
    expect(onTogglePanel).toHaveBeenCalledWith("layers");
  });

  it("marks the open tab pressed", () => {
    render(<CanvasDock {...BASE} openPanel="overlays" />);
    const overlaysTab = screen.getAllByRole("button", { pressed: true })[0];
    expect(overlaysTab.textContent).toContain("Overlays");
  });

  it("layers panel: toggles the constraints layer and shows the governance count", () => {
    const onToggleGov = vi.fn();
    render(
      <CanvasDock
        {...BASE}
        openPanel="layers"
        govOn={false}
        govCount={7}
        onToggleGov={onToggleGov}
      />,
    );
    expect(screen.queryByText("7")).not.toBeNull();
    const sw = screen.getByRole("switch", { name: "Constraints & drivers layer" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(onToggleGov).toHaveBeenCalledWith(true);
  });

  it("layers panel: hides the provenance link when the container has no handler", () => {
    render(<CanvasDock {...BASE} openPanel="layers" onOpenActivityHistory={undefined} />);
    expect(screen.queryByText("Open provenance trails (Activity)")).toBeNull();
  });

  it("layers panel: opening provenance trails calls the container's handler", () => {
    const onOpenActivityHistory = vi.fn();
    render(
      <CanvasDock
        {...BASE}
        openPanel="layers"
        onOpenActivityHistory={onOpenActivityHistory}
      />,
    );
    fireEvent.click(screen.getByText("Open provenance trails (Activity)"));
    expect(onOpenActivityHistory).toHaveBeenCalledTimes(1);
  });

  it("overlays panel: toggles the impact-of-selection overlay", () => {
    const onToggleImpact = vi.fn();
    render(
      <CanvasDock
        {...BASE}
        openPanel="overlays"
        impactOn
        onToggleImpact={onToggleImpact}
      />,
    );
    const sw = screen.getByRole("switch", { name: "Impact of selection overlay" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    expect(onToggleImpact).toHaveBeenCalledWith(false);
  });

  it("overlays panel: hides the version-diff link with no handler, shows it with one", () => {
    const { rerender } = render(
      <CanvasDock {...BASE} openPanel="overlays" onOpenVersions={undefined} />,
    );
    expect(screen.queryByText("Open version diff (Versions)")).toBeNull();

    const onOpenVersions = vi.fn();
    rerender(
      <CanvasDock {...BASE} openPanel="overlays" onOpenVersions={onOpenVersions} />,
    );
    fireEvent.click(screen.getByText("Open version diff (Versions)"));
    expect(onOpenVersions).toHaveBeenCalledTimes(1);
  });

  it("versions panel: lists every version, marking only the current one 'latest'", () => {
    render(<CanvasDock {...BASE} openPanel="versions" versions={VERSIONS} />);
    expect(screen.queryByText("v3")).not.toBeNull();
    expect(screen.queryByText("v2")).not.toBeNull();
    expect(screen.getAllByText("latest")).toHaveLength(1);
  });

  it("versions panel: opening the versions page calls the container's handler", () => {
    const onOpenVersions = vi.fn();
    render(
      <CanvasDock
        {...BASE}
        openPanel="versions"
        versions={VERSIONS}
        onOpenVersions={onOpenVersions}
      />,
    );
    fireEvent.click(screen.getByText("Open versions page"));
    expect(onOpenVersions).toHaveBeenCalledTimes(1);
  });

  it("versions panel: renders with no navigate-out button when there is no handler", () => {
    render(<CanvasDock {...BASE} openPanel="versions" versions={VERSIONS} />);
    expect(screen.queryByText("Open versions page")).toBeNull();
  });
});
