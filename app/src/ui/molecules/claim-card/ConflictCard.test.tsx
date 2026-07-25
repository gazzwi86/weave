import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ConflictCard } from "./ConflictCard";
import type { ConflictOption } from "./ConflictCard";

const options: [ConflictOption, ConflictOption] = [
  {
    who: "Ben Melbourne",
    claim: "Inventory owns par levels — admin sets them from usage data.",
    onSource: vi.fn(),
  },
  {
    who: "Rod Sampera",
    claim: "Kitchen owns its own pars — admin only sanity-checks the totals.",
    onSource: vi.fn(),
  },
];

describe("ConflictCard", () => {
  it("shows the contested question and both claims", () => {
    render(<ConflictCard question="Who owns setting par levels?" options={options} />);
    expect(
      screen.getByText(/Two SMEs disagree — Who owns setting par levels\?/),
    ).toBeTruthy();
    expect(screen.getByText("Ben Melbourne")).toBeTruthy();
    expect(screen.getByText(/Kitchen owns its own pars/)).toBeTruthy();
  });

  it("routes each source link to its own option", () => {
    render(<ConflictCard question="Who owns par levels?" options={options} />);
    const links = screen.getAllByText("↳ source utterance");
    fireEvent.click(links[0]);
    expect(options[0].onSource).toHaveBeenCalledOnce();
    expect(options[1].onSource).not.toHaveBeenCalled();
  });

  it("renders note and action slot when given, omits the row otherwise", () => {
    const { rerender } = render(<ConflictCard question="q" options={options} />);
    expect(screen.queryByText("Start a Delphi round")).toBeNull();
    rerender(
      <ConflictCard
        question="q"
        options={options}
        note="Both claims stay staged."
        action={<button type="button">Start a Delphi round</button>}
      />,
    );
    expect(screen.getByText("Both claims stay staged.")).toBeTruthy();
    expect(screen.getByText("Start a Delphi round")).toBeTruthy();
  });
});
