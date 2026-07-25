import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { AppShell } from "./AppShell";

/*
 * Slot stubs only — the real IconRail / Sidebar / Topbar organisms are built
 * by parallel agents and get wired by the (workspace) layout container.
 */

const railStub = (
  <nav
    aria-label="Primary"
    className="flex w-14 flex-none flex-col items-center gap-1 border-r border-border bg-surface py-3"
  >
    <span className="mb-4 h-8 w-8 rounded-md bg-accent-gradient" />
    {["Explore", "Constitution", "Governance", "Settings"].map((label) => (
      <span key={label} title={label} className="h-10 w-10 rounded-md bg-hover" />
    ))}
  </nav>
);

const sidebarStub = (
  <div className="h-full w-[232px] border-r border-border bg-surface px-3 py-4">
    <p className="px-2 pb-3 text-[12px] font-semibold tracking-[0.08em] text-text-subtle uppercase">
      Constitution
    </p>
    {["Explore", "Glossary", "Versions", "Import"].map((label, i) => (
      <p
        key={label}
        className={`mb-px rounded-sm px-2 py-1.5 text-[14px] whitespace-nowrap ${
          i === 0 ? "bg-accent-soft font-semibold text-accent" : "text-text-muted"
        }`}
      >
        {label}
      </p>
    ))}
  </div>
);

const contentStub = (
  <div className="flex h-full items-center justify-center">
    <div className="glass px-8 py-6 text-md text-text-muted">
      Body area — screens/canvases render here.
    </div>
  </div>
);

const copilotStub = (
  <button
    type="button"
    className="fixed top-1/2 right-0 z-[140] -translate-y-1/2 rounded-l-[10px] border border-r-0 border-border-strong bg-raised px-2 py-3 text-xs font-semibold text-text-muted [writing-mode:vertical-rl]"
  >
    Copilot
  </button>
);

const meta = {
  title: "Templates/AppShell",
  component: AppShell,
  parameters: { layout: "fullscreen" },
  args: {
    rail: railStub,
    sidebar: sidebarStub,
    // Function slot — receives the lifted collapse state from the shell.
    topbar: ({ sidebarCollapsed, toggleSidebar }) => (
      <header className="flex h-12 flex-none items-center gap-4 border-b border-border bg-bg px-4">
        <button
          type="button"
          aria-label="Toggle sidebar"
          aria-expanded={!sidebarCollapsed}
          onClick={toggleSidebar}
          className="flex h-7 w-7 items-center justify-center rounded-sm text-text-subtle hover:bg-hover hover:text-text"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
          </svg>
        </button>
        <span className="text-[14px] whitespace-nowrap text-text-muted">
          Constitution <span className="text-text-subtle">/</span>{" "}
          <b className="font-medium text-text">Explore</b>
        </span>
      </header>
    ),
    children: contentStub,
  },
} satisfies Meta<typeof AppShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** rail | sidebar | topbar + body — the mock's `.app-shell` frame. */
export const Default: Story = {};

/** All optional slots mounted (copilot tab on the right edge). */
export const WithCopilot: Story = {
  args: { copilot: copilotStub },
};

/**
 * Collapse state lives in the shell: the topbar slot toggles it and the
 * sidebar wrapper animates to zero width. Asserted relative to the initial
 * state, since viewports under 1280px auto-collapse on mount.
 */
export const SidebarToggle: Story = {
  play: async ({ canvas, userEvent }) => {
    const toggle = canvas.getByRole("button", { name: "Toggle sidebar" });
    const initial = toggle.getAttribute("aria-expanded");
    const flipped = initial === "true" ? "false" : "true";
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", flipped);
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", initial ?? "true");
  },
};
