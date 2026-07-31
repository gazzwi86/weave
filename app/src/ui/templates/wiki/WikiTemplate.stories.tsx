import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import governanceJson from "@seed/data/governance.json";
import graphJson from "@seed/data/graph.json";
import wikiJson from "@seed/data/wiki.json";
import type { Statement } from "@/lib/schemas/governance";
import type { Graph } from "@/lib/schemas/graph";
import type { NewChange } from "@/lib/schemas/proposals";
import type { WikiPage } from "@/lib/schemas/wiki";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { WikiTemplate } from "./WikiTemplate";
import type { WikiEntityRef } from "./wikiParse";
import { GATE_REASONS, type Gates } from "../permissions";

const graph = graphJson as unknown as Graph;
const PAGES = wikiJson.pages as unknown as WikiPage[];
const SECTIONS: Record<string, string> = wikiJson.sections;

const ENTITIES: WikiEntityRef[] = graph.nodes.map((n) => ({
  id: n.id,
  label: n.name,
  color: graph.kinds[n.kind].color,
  kindLabel: graph.kinds[n.kind].label,
  iri: n.iri,
}));

const STATEMENTS = (governanceJson.statements as unknown as Statement[]).map((s) => ({
  name: s.name,
  quote: s.quote,
  document: s.document,
  section: s.section,
  rfc: s.rfc,
  shape: s.shape ?? undefined,
}));

/**
 * Story host — plays the container's role: holds selection, serves pages, and
 * resolves the staged PAGE change. `outcome` picks which mutation lifecycle the
 * template sees — "success" drives onSuccess (the toast), "error" drives onError
 * (error toast + optimistic rollback), mirroring a chaos 500.
 */
function WikiHost({
  initialId,
  outcome = "success",
  onStageChange,
  gates,
}: Readonly<{
  initialId: string | null;
  outcome?: "success" | "error";
  onStageChange?: (change: NewChange) => void;
  gates?: Gates;
}>) {
  const [activeId, setActiveId] = useState<string | null>(initialId);
  return (
    <WikiTemplate
      workspaceName="Bellbird Coffee"
      pages={PAGES}
      sections={SECTIONS}
      entities={ENTITIES}
      statements={STATEMENTS}
      activeId={activeId}
      page={PAGES.find((p) => p.id === activeId)}
      onSelectPage={setActiveId}
      onStageChange={(change, result) => {
        onStageChange?.(change);
        if (outcome === "error") result.onError();
        else result.onSuccess();
      }}
      onOpenEntity={fn()}
      gates={gates}
    />
  );
}

const meta = {
  title: "Templates/WikiTemplate",
  component: WikiHost,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <ToastProvider>
        <Story />
      </ToastProvider>
    ),
  ],
  args: { initialId: null, onStageChange: fn() },
} satisfies Meta<typeof WikiHost>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Home: Story = {
  play: async ({ canvas, userEvent }) => {
    // Derived bundle + coverage numbers from wiki.json × graph.json.
    await expect(canvas.getByText("Bellbird Coffee wiki")).toBeInTheDocument();
    await expect(canvas.getByText(/of 45 entities have a page/)).toBeInTheDocument();
    // Scaffold action stages a draft and flips the row state.
    const scaffolds = canvas.getAllByRole("button", { name: /Scaffold/ });
    await userEvent.click(scaffolds[0]);
    await expect(canvas.getByText("✓ draft staged")).toBeInTheDocument();
    await waitFor(() =>
      expect(canvas.getByText(/Scaffolded a draft page for/)).toBeInTheDocument(),
    );
  },
};

export const PageWithAnnotations: Story = {
  args: { initialId: "governance/food-safety-manual-v2" },
  play: async ({ canvas }) => {
    // Typed markdown renders: headings, entity chips, extracted-statement spans.
    await expect(canvas.getByText("§2 Temperature control")).toBeInTheDocument();
    await expect(
      canvas.getByText(/Temperature logs MUST be retained/),
    ).toBeInTheDocument();
    // Frontmatter panel mirrors the page's typed metadata.
    await expect(canvas.getByText("policy-doc")).toBeInTheDocument();
    await expect(canvas.getByText(/one substrate, two surfaces/)).toBeInTheDocument();
  },
};

export const TreeNavigation: Story = {
  play: async ({ canvas, userEvent }) => {
    // Folder counts are derived; selecting a file opens the page.
    await userEvent.click(canvas.getByRole("treeitem", { name: "The Bellbird way" }));
    await expect(canvas.getByText(/Bellbird is a regulars business/)).toBeInTheDocument();
    // Wikilinks navigate between pages, never app screens.
    await userEvent.click(canvas.getByRole("button", { name: "par levels" }));
    await expect(
      canvas.getByText(/A par level is the answer to one question/),
    ).toBeInTheDocument();
  },
};

export const EditAndSave: Story = {
  args: { initialId: "domains/kitchen/prep-routines" },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit page" }));
    await expect(canvas.getByText(/Editing — Prep routines/)).toBeInTheDocument();
    // Create-link searches wiki pages + entities.
    await userEvent.click(canvas.getByRole("button", { name: /Create link/ }));
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("drawer not open");
      return within(el as HTMLElement);
    });
    await userEvent.type(dialog.getByLabelText("Search pages and entities"), "par");
    await expect(dialog.getByText("Par levels — why they exist")).toBeInTheDocument();
    await userEvent.click(dialog.getByText("Par levels — why they exist"));
    // Save stages the edit as a PAGE change on the proposal.
    await userEvent.click(canvas.getByRole("button", { name: "Save to proposal" }));
    await waitFor(() =>
      expect(
        canvas.getByText(/Saved to proposal “Menu refresh Q3” as a PAGE change./),
      ).toBeInTheDocument(),
    );
    // Save POSTs a PAGE change to the proposal (BFF wiring, T1f).
    await expect(args.onStageChange).toHaveBeenCalledWith(
      expect.objectContaining({ tag: "PAGE" }),
    );
  },
};

export const NewPage: Story = {
  play: async ({ canvas, userEvent, args }) => {
    // Free-standing creation — no entity gap, no governance doc.
    await userEvent.click(canvas.getByRole("button", { name: "New page" }));
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("drawer not open");
      return within(el as HTMLElement);
    });
    // Title is required — staging with an empty title is blocked.
    await userEvent.click(dialog.getByRole("button", { name: "Stage page" }));
    await expect(dialog.getByText("Give the page a title.")).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Title"), "Why we exist");
    await userEvent.click(dialog.getByRole("button", { name: "Stage page" }));
    await waitFor(() =>
      expect(canvas.getByText(/Staged a new page “Why we exist”/)).toBeInTheDocument(),
    );
    await expect(args.onStageChange).toHaveBeenCalledWith(
      expect.objectContaining({ tag: "PAGE", entity: "Why we exist" }),
    );
  },
};

export const ScaffoldError: Story = {
  args: { outcome: "error" },
  play: async ({ canvas, userEvent }) => {
    // Chaos 500: the optimistic "draft staged" rolls back and an error toast fires.
    const scaffolds = canvas.getAllByRole("button", { name: /Scaffold/ });
    await userEvent.click(scaffolds[0]);
    await waitFor(() =>
      expect(canvas.getByText(/Couldn’t scaffold a page for/)).toBeInTheDocument(),
    );
    // No false success — the row never shows a staged draft.
    await expect(canvas.queryByText("✓ draft staged")).not.toBeInTheDocument();
  },
};

export const SaveError: Story = {
  args: { initialId: "domains/kitchen/prep-routines", outcome: "error" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit page" }));
    await userEvent.click(canvas.getByRole("button", { name: "Save to proposal" }));
    // Chaos 500: error toast, and the editor reopens instead of a false "Saved".
    await waitFor(() =>
      expect(canvas.getByText(/Couldn’t save “Prep routines”/)).toBeInTheDocument(),
    );
    await expect(canvas.getByText(/Editing — Prep routines/)).toBeInTheDocument();
    await expect(
      canvas.queryByText(/Saved to proposal .* as a PAGE change./),
    ).not.toBeInTheDocument();
  },
};

export const DeleteError: Story = {
  args: { initialId: "company/why-bellbird", outcome: "error" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("confirm not open");
      return within(el as HTMLElement);
    });
    await userEvent.click(dialog.getByRole("button", { name: "Delete" }));
    // Chaos 500: error toast, and the page stays selected (rollback).
    await waitFor(() =>
      expect(
        canvas.getByText(/Couldn’t delete “Why Bellbird exists”/),
      ).toBeInTheDocument(),
    );
    await expect(
      canvas.getByText(/specialty-grade coffee, zero gatekeeping/),
    ).toBeInTheDocument();
  },
};

export const HistoryDrawer: Story = {
  args: { initialId: "capabilities/inventory/par-levels-rationale" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /History$/ }));
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("drawer not open");
      return within(el as HTMLElement);
    });
    await expect(dialog.getByText(/prov:wasRevisionOf chain/)).toBeInTheDocument();
    // Revisions with diffs expose the markdown diff inline.
    await userEvent.click(
      dialog.getAllByRole("button", { name: "View markdown diff" })[0],
    );
    await expect(
      dialog.getByText(/- Par levels are reviewed quarterly./),
    ).toBeInTheDocument();
  },
};

export const DeleteWithUndo: Story = {
  args: { initialId: "company/why-bellbird" },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("confirm not open");
      return within(el as HTMLElement);
    });
    await expect(dialog.getByText(/recorded as a DEL PAGE change/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Delete" }));
    // Back on home, the page is out of the tree, with an undo toast.
    await waitFor(() =>
      expect(canvas.getByText(/Deleted “Why Bellbird exists”/)).toBeInTheDocument(),
    );
    await expect(
      canvas.queryByRole("treeitem", { name: /Why Bellbird exists/ }),
    ).not.toBeInTheDocument();
    // Delete POSTs a PAGE change to the proposal (BFF wiring, T1f).
    await expect(args.onStageChange).toHaveBeenCalledWith(
      expect.objectContaining({ tag: "PAGE" }),
    );
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(canvas.getByText(/Restored “Why Bellbird exists”/)).toBeInTheDocument(),
    );
    await expect(
      canvas.getByText(/specialty-grade coffee, zero gatekeeping/),
    ).toBeInTheDocument();
  },
};

/** A READER: New page / Edit page / Delete / Scaffold are all visibly off. */
export const GatedForReader: Story = {
  args: { initialId: "company/culture", gates: { stage: GATE_REASONS.stage } },
};
