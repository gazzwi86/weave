import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WikiPageRenderer } from "./WikiPageRenderer";
import type { WikiBlock } from "./WikiPageRenderer";

const blocks: WikiBlock[] = [
  { kind: "heading", spans: ["How pars are set"] },
  {
    kind: "paragraph",
    spans: [
      "The ",
      { kind: "entity", id: "art-par", label: "PAR sheet", color: "#16a34a" },
      " runs off ",
      { kind: "wikilink", path: "domains/kitchen/prep-routines", label: "prep routines" },
      " with pars set ",
      { kind: "i", text: "low on purpose" },
      " — ",
      { kind: "b", text: "counts first" },
      ". ",
      {
        kind: "annotation",
        text: "Temperature logs must be retained.",
        card: <span>Extracted statement</span>,
      },
    ],
  },
];

const setup = () => {
  const onWikilink = vi.fn();
  const onEntity = vi.fn();
  render(
    <WikiPageRenderer
      title="Par levels — why they exist"
      blocks={blocks}
      onWikilink={onWikilink}
      onEntity={onEntity}
    />,
  );
  return { onWikilink, onEntity };
};

describe("WikiPageRenderer", () => {
  it("renders title, headings and inline formatting", () => {
    setup();
    expect(
      screen.getByRole("heading", { level: 2, name: "Par levels — why they exist" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: "How pars are set" }),
    ).toBeTruthy();
    expect(screen.getByText("counts first").tagName).toBe("B");
    expect(screen.getByText("low on purpose").tagName).toBe("I");
  });

  it("fires the wikilink callback with the page path", () => {
    const { onWikilink } = setup();
    fireEvent.click(screen.getByText("prep routines"));
    expect(onWikilink).toHaveBeenCalledWith("domains/kitchen/prep-routines");
  });

  it("fires the entity callback with the entity id", () => {
    const { onEntity } = setup();
    fireEvent.click(screen.getByText("PAR sheet"));
    expect(onEntity).toHaveBeenCalledWith("art-par");
  });

  it("renders annotation spans focusable with their hover card slot", () => {
    setup();
    const stmt = screen.getByText(/Temperature logs must be retained/);
    expect(stmt.getAttribute("tabindex")).toBe("0");
    // Card markup is present (revealed on hover/focus via CSS)
    expect(screen.getByText("Extracted statement")).toBeTruthy();
  });
});
