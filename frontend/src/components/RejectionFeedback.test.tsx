import { createMemoryHistory } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import { makeRouter } from "../router";
import { mockApi, row, WORKFLOW } from "../test/mockApi";
import { FEEDBACK_MAX, feedbackLength, wasRejected } from "../utils/rejection";

const FEEDBACK = "  Strong systems design ✓\n\nWanted more Go.  ";
const MOVE = "/api/v1/applications/a1/move";
const PUT = "/api/v1/applications/a1/rejection-feedback";

const event = (id: string, from: string | null, to: string, undo_of?: string) => ({
  id,
  application_id: "a1",
  kind: "stage_change",
  occurred_at: "2026-09-20T10:00:00Z",
  from_stage: from,
  to_stage: to,
  summary: null,
  data: undo_of ? { undo_of } : {},
  created_at: "2026-09-20T10:00:00Z",
});
const detail = (overrides: Record<string, unknown> = {}) => ({
  ...row(),
  rejection_feedback: null as string | null,
  events: [event("e1", null, "applied")],
  contacts: [],
  allowed_next: ["screen", "rejected"],
  suggested_next: ["screen", "rejected"],
  can_undo: false,
  documents: [],
  duplicates: [],
  ...overrides,
});
const REJECTED = { stage: "rejected", stage_name: "Rejected", stage_kind: "closed" };

/** The application's page, on a server that saves what it's sent. */
function show(overrides: Record<string, unknown> = {}) {
  let app = detail(overrides);
  const calls = mockApi({
    "/api/v1/workflow": WORKFLOW,
    "GET /api/v1/applications/a1": () => app,
    [`POST ${MOVE}`]: (_url: URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { rejection_feedback?: string };
      const sent = body.rejection_feedback;
      app = {
        ...app,
        ...REJECTED,
        ...(sent === undefined ? {} : { rejection_feedback: sent.trim() ? sent : null }),
      };
      return app;
    },
    [`PUT ${PUT}`]: (_url: URL, init?: RequestInit) => {
      const { feedback } = JSON.parse(String(init?.body)) as { feedback: string };
      app = { ...app, rejection_feedback: feedback.trim() ? feedback : null };
      return app;
    },
    "/api/v1/contacts": [],
    "/api/v1/roles": [],
    "/api/v1/documents": [],
    "/api/v1/health": {},
  });
  render(<App router={makeRouter(createMemoryHistory({ initialEntries: ["/applications/a1"] }))} />);
  return calls;
}
const sent = (calls: ReturnType<typeof mockApi>, method: string, path: string) =>
  calls.filter((c) => c.method === method && c.path === path).map((c) => c.body);

async function moveToRejected() {
  fireEvent.click(await screen.findByRole("button", { name: /Move to…/ }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Rejected" }));
  return screen.findByRole("dialog", { name: "Move to Rejected" });
}
const box = (dialog: HTMLElement) => within(dialog).getByLabelText<HTMLTextAreaElement>("What did they say?");
const type = (dialog: HTMLElement, value: string) => fireEvent.change(box(dialog), { target: { value } });
const press = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole("button", { name }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("moving to Rejected", () => {
  it("asks for feedback, saves nothing until confirmed, then shows it as written", async () => {
    const calls = show();
    expect(await screen.findByText("Route:")).toBeInTheDocument();
    expect(screen.queryByText("Rejection feedback")).not.toBeInTheDocument();
    const dialog = await moveToRejected();
    expect(within(dialog).getByText("Contoso · Backend Engineer")).toBeInTheDocument();
    type(dialog, FEEDBACK);
    expect(sent(calls, "POST", MOVE)).toEqual([]);
    press(dialog, "Move to Rejected");
    await waitFor(() =>
      expect(sent(calls, "POST", MOVE)).toEqual([
        { to_stage: "rejected", note: null, rejection_feedback: FEEDBACK },
      ]),
    );
    expect(await screen.findByText("Rejection feedback")).toBeInTheDocument();
    expect(screen.getByText(/Wanted more Go/).textContent).toBe(FEEDBACK);
  });

  it("is optional: with nothing typed, the move sends no feedback", async () => {
    const calls = show();
    press(await moveToRejected(), "Move to Rejected");
    await waitFor(() => expect(sent(calls, "POST", MOVE)).toEqual([{ to_stage: "rejected", note: null }]));
    expect(await screen.findByText(/Nothing added yet/)).toBeInTheDocument();
  });

  it("Cancel moves nothing", async () => {
    const calls = show();
    const dialog = await moveToRejected();
    type(dialog, "Never mind");
    press(dialog, "Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent(calls, "POST", MOVE)).toEqual([]);
  });

  it("rejected again, it starts with last time's feedback, and emptying it clears it", async () => {
    const calls = show({ rejection_feedback: "First time" });
    const dialog = await moveToRejected();
    expect(box(dialog)).toHaveValue("First time");
    type(dialog, "");
    press(dialog, "Move to Rejected");
    await waitFor(() =>
      expect(sent(calls, "POST", MOVE)).toEqual([
        { to_stage: "rejected", note: null, rejection_feedback: "" },
      ]),
    );
  });

  it("refuses text over the limit instead of cutting it short", async () => {
    show();
    const dialog = await moveToRejected();
    type(dialog, "x".repeat(FEEDBACK_MAX + 1));
    expect(within(dialog).getByText(/the most it can keep is/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Move to Rejected" })).toBeDisabled();
    type(dialog, "x".repeat(FEEDBACK_MAX));
    expect(within(dialog).getByRole("button", { name: "Move to Rejected" })).toBeEnabled();
  });
});

describe("the feedback on an application", () => {
  it("can be added later, edited and cleared", async () => {
    const calls = show(REJECTED);
    fireEvent.click(await screen.findByRole("button", { name: "Add feedback" }));
    let dialog = await screen.findByRole("dialog", { name: "Add feedback" });
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(within(dialog).queryByText("Empty it to clear it.")).not.toBeInTheDocument();
    type(dialog, FEEDBACK);
    press(dialog, "Save");
    fireEvent.click(await screen.findByRole("button", { name: "Edit feedback" }));
    dialog = await screen.findByRole("dialog", { name: "Edit feedback" });
    expect(box(dialog)).toHaveValue(FEEDBACK);
    expect(within(dialog).getByText("Empty it to clear it.")).toBeInTheDocument();
    type(dialog, "");
    press(dialog, "Save");
    expect(await screen.findByText(/Nothing added yet/)).toBeInTheDocument();
    expect(sent(calls, "PUT", PUT)).toEqual([{ feedback: FEEDBACK }, { feedback: "" }]);
  });

  it("asks before Escape throws away what you typed, and closes freely when nothing changed", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    show({ ...REJECTED, rejection_feedback: "Kept" });
    fireEvent.click(await screen.findByRole("button", { name: "Edit feedback" }));
    const dialog = await screen.findByRole("dialog");
    type(dialog, "Half a thought");
    fireEvent.keyDown(box(dialog), { key: "Escape" });
    expect(confirm).toHaveBeenCalledWith("Close without saving the feedback you typed?");
    expect(box(dialog)).toHaveValue("Half a thought");
    type(dialog, "Kept");
    fireEvent.keyDown(box(dialog), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("stays after the rejection is undone", async () => {
    show({ rejection_feedback: "They may yet call" });
    expect(await screen.findByText("They may yet call")).toBeInTheDocument();
  });
});

describe("the rules it shares with the API", () => {
  const app = (stage: string, events: ReturnType<typeof event>[]) =>
    ({ stage, events }) as unknown as Parameters<typeof wasRejected>[0];

  it("knows whether an application was rejected", () => {
    const rejected = event("e2", "applied", "rejected");
    expect(wasRejected(app("rejected", []))).toBe(true);
    expect(wasRejected(app("applied", [event("e1", null, "applied")]))).toBe(false);
    // Reopened: it was rejected once.
    expect(wasRejected(app("screen", [rejected, event("e3", "rejected", "screen")]))).toBe(true);
    // Undone: it wasn't.
    expect(wasRejected(app("applied", [rejected, event("e3", "rejected", "applied", "e2")]))).toBe(false);
  });

  it("counts characters as the API does", () => {
    expect(feedbackLength("👍👍")).toBe(2);
  });
});
