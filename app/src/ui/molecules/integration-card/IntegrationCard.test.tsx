import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { IntegrationCard } from "./IntegrationCard";
import type { IntegrationCardProps } from "./IntegrationCard";

const setup = (props: Partial<IntegrationCardProps> = {}) => {
  const onAction = vi.fn();
  render(
    <IntegrationCard
      name="Square POS"
      category="POS"
      monogram="Sq"
      color="#4A4A55"
      description="Sales, payments & menu items"
      status="connected"
      lastSync="12 min ago"
      onAction={onAction}
      {...props}
    />,
  );
  return onAction;
};

describe("IntegrationCard", () => {
  it("renders monogram, name, category and description", () => {
    setup();
    expect(screen.getByText("Sq")).not.toBeNull();
    expect(screen.getByText("Square POS")).not.toBeNull();
    expect(screen.getByText("POS")).not.toBeNull();
    expect(screen.getByText("Sales, payments & menu items")).not.toBeNull();
  });

  it("connected: sync line and a Manage action", () => {
    const onAction = setup();
    expect(screen.getByText(/Connected · last sync 12 min ago/)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("error: auth-expired state with a primary Reconnect", () => {
    const onAction = setup({ status: "error", lastSync: undefined });
    expect(screen.getByText("Auth expired")).not.toBeNull();
    const button = screen.getByRole("button", { name: "Reconnect" });
    expect(button.className).toContain("bg-accent-gradient");
    fireEvent.click(button);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("available: Connect action and no sync line", () => {
    setup({ status: "available", lastSync: undefined });
    expect(screen.getByText("Available")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Connect" })).not.toBeNull();
    expect(screen.queryByText(/last sync/)).toBeNull();
  });
});
