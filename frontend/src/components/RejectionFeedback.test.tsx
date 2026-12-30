import { createMemoryHistory } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import { makeRouter } from "../router";
import { mockApi, row, WORKFLOW } from "../test/mockApi";

const FEEDBACK = "  Strong systems design ✓\n\nWanted more Go.  ";

const detail = (overrides: Record<string, unknown> = {}) => ({
  ...row({ rejection_feedback: null }),
  events: [],
  contacts: [],
  allowed_next: ["screen", "rejected"],
  suggested_next: ["screen", "rejected"],
  can_undo: true,
  documents: [],
  duplicates: [],
  ...overrides,
});
const rejected = (feedback: string | null) =>
  detail({
    stage: "rejected",
    stage_name: "Rejected",
    stage_kind: "closed",
    rejection_feedback: feedback,
    allowed_next: [],
    suggested_next: [],
  });

/** The application page; saving changes what the next read returns, as the server would. */
async function openPage(app: Record<string, unknown>, workflow: unknown = WORKFLOW) {
  let current = app;
  const calls = mockApi({
    "/api/v1/workflow": workflow,
    "/api/v1/applications": [],
    "GET /api/v1/applications/a1": () => current,
    "POST /api/v1/applications/a1/move": (_url: URL, init: RequestInit | undefined) => {
      const body = JSON.parse(String(init?.body)) as { rejection_feedback?: string };
      return (current = rejected(body.rejection_feedback?.trim() ? body.rejection_feedback : null));
    },
    "PUT /api/v1/applications/a1/rejection-feedback": (_url: URL, init: RequestInit | undefined) => {
      const { feedback } = JSON.parse(String(init?.body)) as { feedback: string };
      return (current = { ...current, rejection_feedback: feedback.trim() ? feedback : null });
    },
  });
  render(<App router={makeRouter(createMemoryHistory({ initialEntries: ["/applications/a1"] }))} />);
  await screen.findByRole("heading", { name: "Backend Engineer" });
  return { sent: (method: string) => calls.filter((c) => c.method === method).map((c) => c.body) };
}

const reject = async (stage = "Rejected") => {
  fireEvent.click(screen.getByRole("button", { name: /Move to/ }));
  fireEvent.click(await screen.findByRole("menuitem", { name: stage }));
  return screen.findByRole("dialog", { name: `Move to ${stage}` });
};
const box = (dialog: HTMLElement) => within(dialog).getByLabelText<HTMLTextAreaElement>("What did they say?");
const type = (dialog: HTMLElement, value: string) => fireEvent.change(box(dialog), { target: { value } });
const press = (dialog: HTMLElement, name: string) =>
  fireEvent.click(within(dialog).getByRole("button", { name }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

afterEach(() => vi.unstubAllGlobals());

describe("moving to Rejected", () => {
  it("asks for their feedback, sends it as written with the move, and shows it", async () => {
    const { sent } = await openPage(detail());
    expect(screen.queryByRole("group", { name: "Their feedback" })).not.toBeInTheDocument();
    const dialog = await reject();
    type(dialog, FEEDBACK);
    expect(sent("POST")).toEqual([]);
    press(dialog, "Move to Rejected");
    await closed();
    expect(sent("POST")).toEqual([{ to_stage: "rejected", note: null, rejection_feedback: FEEDBACK }]);
    expect(await screen.findByRole("group", { name: "Their feedback" })).toHaveTextContent("Wanted more Go.");
  });

  it("moves without any, leaving the field out", async () => {
    const { sent } = await openPage(detail());
    press(await reject(), "Move to Rejected");
    await closed();
    expect(sent("POST")).toEqual([{ to_stage: "rejected", note: null }]);
    expect(await screen.findByText("No feedback added.")).toBeInTheDocument();
  });

  it("does nothing when cancelled", async () => {
    const { sent } = await openPage(detail());
    const dialog = await reject();
    type(dialog, "Never mind");
    press(dialog, "Cancel");
    await closed();
    expect(sent("POST")).toEqual([]);
  });

  it("starts from the feedback it already has, and emptying it clears it", async () => {
    const { sent } = await openPage(detail({ rejection_feedback: "First time" }));
    const dialog = await reject();
    expect(box(dialog)).toHaveValue("First time");
    expect(within(dialog).getByText(/empty it to remove it/)).toBeInTheDocument();
    type(dialog, "");
    press(dialog, "Move to Rejected");
    await closed();
    expect(sent("POST")).toEqual([{ to_stage: "rejected", note: null, rejection_feedback: "" }]);
  });

  it("goes by the stage's id, and shows your own name for it", async () => {
    const stages = WORKFLOW.stages.map((s) => (s.id === "rejected" ? { ...s, name: "Turned down" } : s));
    await openPage(detail(), { ...WORKFLOW, stages });
    await reject("Turned down");
  });
});

describe("their feedback on an application", () => {
  it("is added later, then edited", async () => {
    const { sent } = await openPage(rejected(null));
    fireEvent.click(await screen.findByRole("button", { name: "Add their feedback" }));
    let dialog = await screen.findByRole("dialog", { name: "Add their feedback" });
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    type(dialog, "Wanted more Go");
    press(dialog, "Save");
    await closed();
    fireEvent.click(await screen.findByRole("button", { name: "Edit their feedback" }));
    dialog = await screen.findByRole("dialog", { name: "Edit their feedback" });
    expect(box(dialog)).toHaveValue("Wanted more Go");
    type(dialog, "Went with someone local");
    press(dialog, "Save");
    await closed();
    expect(await screen.findByText("Went with someone local")).toBeInTheDocument();
    expect(sent("PUT")).toEqual([{ feedback: "Wanted more Go" }, { feedback: "Went with someone local" }]);
  });

  it("still shows once it's no longer rejected", async () => {
    await openPage(detail({ rejection_feedback: "Kept" }));
    expect(await screen.findByText("Kept")).toBeInTheDocument();
  });

  it("says how much too long it is, and won't save it", async () => {
    await openPage(rejected(null));
    fireEvent.click(await screen.findByRole("button", { name: "Add their feedback" }));
    const dialog = await screen.findByRole("dialog");
    type(dialog, "✓".repeat(9_999) + "🎉"); // 10,000 characters as the API counts them
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeEnabled();
    type(dialog, "x".repeat(10_002));
    expect(within(dialog).getByText("2 characters over the limit of 10,000")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("isn't offered by a server too old to keep it", async () => {
    await openPage({ ...rejected(null), rejection_feedback: undefined });
    expect(screen.queryByRole("group", { name: "Their feedback" })).not.toBeInTheDocument();
  });
});
