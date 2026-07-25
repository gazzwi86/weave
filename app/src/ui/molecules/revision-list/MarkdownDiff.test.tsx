import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MarkdownDiff } from "./MarkdownDiff";

describe("MarkdownDiff", () => {
  it("colors added, deleted and context lines", () => {
    render(
      <MarkdownDiff
        lines={[
          ["ctx", "## How pars are set"],
          ["del", "- Reviewed quarterly."],
          ["add", "- Reviewed monthly."],
        ]}
      />,
    );
    expect(screen.getByText("## How pars are set").className).toContain(
      "text-text-subtle",
    );
    expect(screen.getByText("- Reviewed quarterly.").className).toContain("text-danger");
    expect(screen.getByText("- Reviewed monthly.").className).toContain("text-success");
  });
});
