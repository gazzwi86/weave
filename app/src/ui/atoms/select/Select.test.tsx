import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Select } from "./Select";

describe("Select", () => {
  it("wires label to the select and renders options", () => {
    render(
      <Select label="Broader" defaultValue="espresso">
        <option value="">— none —</option>
        <option value="espresso">Espresso drinks</option>
      </Select>,
    );
    const select = screen.getByRole("combobox", { name: "Broader" });
    expect((select as HTMLSelectElement).value).toBe("espresso");
  });

  it("marks errors on the select", () => {
    render(
      <Select label="Kind" error="Pick a kind.">
        <option>Process</option>
      </Select>,
    );
    const select = screen.getByRole("combobox", { name: "Kind" });
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(select.className).toContain("border-danger");
  });

  it("disables the control", () => {
    render(
      <Select label="Kind" disabled>
        <option>Process</option>
      </Select>,
    );
    const select = screen.getByRole("combobox", { name: "Kind" });
    expect((select as HTMLSelectElement).disabled).toBe(true);
  });
});
