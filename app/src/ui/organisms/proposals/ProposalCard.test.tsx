import { describe, expect, it, vi } from "vitest";

import { render, screen, fireEvent } from "@testing-library/react";

import { BranchBanner } from "./BranchBanner";
import { ProposalCard, type Proposal } from "./ProposalCard";

const change = (
  tag: Proposal["changes"][number]["tag"],
  status: Proposal["changes"][number]["status"] = "pending",
): Proposal["changes"][number] => ({
  entity: "Thing",
  kind: "Dimension",
  tag,
  note: "a note",
  status,
});

const OPEN: Proposal = {
  id: "menu",
  name: "Menu refresh Q3",
  status: "open",
  owner: "Shelley Hamer",
  opened: "Jul 21",
  changes: [
    change("ADD", "accepted"),
    change("ADD"),
    change("MOD"),
    change("DEL", "rejected"),
  ],
};

describe("ProposalCard", () => {
  it("derives count chips and the review meter from changes", () => {
    render(<ProposalCard proposal={OPEN} onOpen={vi.fn()} />);
    expect(screen.getByText("+2")).toBeTruthy();
    expect(screen.getByText("~1")).toBeTruthy();
    expect(screen.getByText("−1")).toBeTruthy();
    expect(screen.queryByText(/¶/)).toBeNull(); // no PAGE changes
    expect(screen.getByText("2/4 reviewed")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText("opened Jul 21")).toBeTruthy();
  });

  it("shows merged date and no meter for merged proposals", () => {
    render(
      <ProposalCard
        proposal={{
          ...OPEN,
          status: "merged",
          mergedOn: "Jul 18",
          changes: [change("PAGE", "accepted")],
        }}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByText("merged")).toBeTruthy();
    expect(screen.getByText("merged Jul 18")).toBeTruthy();
    expect(screen.getByText("¶1")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("reports its id on head click and renders children only while open", () => {
    const onOpen = vi.fn();
    const { rerender } = render(
      <ProposalCard proposal={OPEN} onOpen={onOpen}>
        <div>detail panel</div>
      </ProposalCard>,
    );
    expect(screen.queryByText("detail panel")).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(onOpen).toHaveBeenCalledWith("menu");
    rerender(
      <ProposalCard proposal={OPEN} onOpen={onOpen} open>
        <div>detail panel</div>
      </ProposalCard>,
    );
    expect(screen.getByText("detail panel")).toBeTruthy();
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("true");
  });
});

describe("BranchBanner", () => {
  it("names the proposal and exits via the callback", () => {
    const onExit = vi.fn();
    render(<BranchBanner proposalName="Menu refresh Q3" onExit={onExit} />);
    expect(screen.getByRole("status").textContent).toContain("Menu refresh Q3");
    fireEvent.click(screen.getByRole("button", { name: "Exit" }));
    expect(onExit).toHaveBeenCalledOnce();
  });
});
