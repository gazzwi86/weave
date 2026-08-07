// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import type { SavedCompetencyQuestion } from "@/lib/schemas/competency";

import { QuestionsPanel } from "./QuestionsPanel";

/**
 * QuestionsPanel (Phase 3b task 4). The panel self-fetches — see the doc
 * comment on QuestionsPanel.tsx — so every test stubs `window.fetch`, same
 * convention `SettingsModelsTemplate.test.tsx` uses for AgentPermissionsCard.
 */
const QUESTIONS: SavedCompetencyQuestion[] = [
  {
    id: "cq-pass",
    question: "Does a passing question exist?",
    sparql: "ASK { ... }",
    expectKind: "ask",
    expectValue: "true",
    enabled: true,
    source: null,
    enforceable: true,
    inertReason: null,
  },
  {
    id: "cq-inert",
    question: "Is an inert term recorded?",
    sparql: "ASK { ... }",
    expectKind: "ask",
    expectValue: "true",
    enabled: true,
    source: null,
    enforceable: false,
    inertReason: "https://ont.bellbird.coffee/nope",
  },
  {
    id: "cq-fail",
    question: "Does a failing-but-enforceable question exist?",
    sparql: "ASK { ... }",
    expectKind: "ask",
    expectValue: "true",
    enabled: true,
    source: null,
    enforceable: true,
    inertReason: null,
  },
];

const RESULTS = {
  passed: 1,
  total: 3,
  results: [
    {
      id: "cq-pass",
      question: "Does a passing question exist?",
      passed: true,
      inert: false,
      expected: "true",
      got: "true",
    },
    {
      id: "cq-inert",
      question: "Is an inert term recorded?",
      passed: false,
      inert: true,
      expected: "true",
      got: "cannot run: no type, property or entity named 'https://ont.bellbird.coffee/nope'",
    },
    {
      id: "cq-fail",
      question: "Does a failing-but-enforceable question exist?",
      passed: false,
      inert: false,
      expected: "true",
      got: "false",
    },
  ],
};

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function stubFetch(role = "owner") {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = urlOf(input);
    if (url.endsWith("/run")) {
      return Promise.resolve(new Response(JSON.stringify(RESULTS)));
    }
    // The panel fetches its own slice, so it also owns `useGates`' members call:
    // the create and run controls are Steward-gated and read the role from here.
    if (url.includes("/api/v1/members")) {
      return Promise.resolve(new Response(JSON.stringify([{ you: true, role }])));
    }
    return Promise.resolve(new Response(JSON.stringify({ questions: QUESTIONS })));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// jsdom has no <dialog> showModal/close — Drawer uses it (QuestionDrawer).
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function stub(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function stub(this: HTMLDialogElement) {
    this.open = false;
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <QuestionsPanel />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("QuestionsPanel", () => {
  beforeEach(() => {
    stubFetch();
  });

  it("shows the score as the headline and puts inert ahead of failing ahead of passing", async () => {
    renderPanel();
    await waitFor(() => {
      expect(screen.getByText("1")).not.toBeNull();
    });
    expect(screen.getByText("/ 3")).not.toBeNull();

    const rows = screen.getAllByText(/^(pass|inert|failing)$/);
    expect(rows.map((r) => r.textContent)).toEqual(["inert", "failing", "pass"]);
  });

  it("marks inert distinctly from failing and never as a plain failure", async () => {
    renderPanel();
    await waitFor(() => {
      expect(screen.getByText("Is an inert term recorded?")).not.toBeNull();
    });
    const inertRow = screen.getByText("Is an inert term recorded?").closest("div")
      ?.parentElement?.parentElement as HTMLElement;
    expect(within(inertRow).getByText("inert")).not.toBeNull();
    expect(within(inertRow).getByText("Add the term")).not.toBeNull();

    const failRow = screen
      .getByText("Does a failing-but-enforceable question exist?")
      .closest("div")?.parentElement?.parentElement as HTMLElement;
    expect(within(failRow).getByText("failing")).not.toBeNull();
    expect(within(failRow).getByText("Inspect the data")).not.toBeNull();
  });

  it("re-runs and rescoring when Run all is clicked", async () => {
    const fetchMock = stubFetch();
    renderPanel();
    await waitFor(() => {
      expect(screen.getByText("1")).not.toBeNull();
    });
    fetchMock.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Run all/ }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/competency-questions/run",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });

  it("opens the new-question drawer and posts a create", async () => {
    const fetchMock = stubFetch();
    renderPanel();
    await waitFor(() => {
      expect(screen.getByText("1")).not.toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: /New question/ }));
    fireEvent.change(screen.getByLabelText(/Question \*/), {
      target: { value: "Is caffeine tracked?" },
    });
    fireEvent.change(screen.getByLabelText(/SPARQL \*/), {
      target: { value: "ASK { ?s ?p ?o }" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add question" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/competency-questions",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });
});

describe("QuestionsPanel gating", () => {
  /*
   * This panel fetches its own slice and so inherits no `editGate` from the
   * template, unlike the props-driven Statements and Checks tabs. It asked for
   * no gate at all, so a Reader saw a live "New question" and could start a
   * model run from "Run all".
   */
  it("gates New question and Run all for a role that cannot author shapes", async () => {
    stubFetch("reader");
    renderPanel();
    const newQuestion = await screen.findByRole("button", { name: /New question/ });
    expect(newQuestion.getAttribute("aria-disabled")).toBe("true");
    const runAll = screen.getByRole("button", { name: /Run all/ });
    expect(runAll.getAttribute("aria-disabled")).toBe("true");
    // Native disabled would take the reason out of the tab order with it.
    expect((runAll as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById("questions-panel-note")?.textContent ?? "").toMatch(
      /Steward/,
    );
  });

  it("leaves both live for a Steward", async () => {
    stubFetch("steward");
    renderPanel();
    const newQuestion = await screen.findByRole("button", { name: /New question/ });
    expect(newQuestion.getAttribute("aria-disabled")).toBeNull();
  });
});
