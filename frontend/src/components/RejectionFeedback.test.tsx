import { createMemoryHistory } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/client";
import { App } from "../App";
import { makeRouter } from "../router";
import { mockApi, row, WORKFLOW } from "../test/mockApi";
import { feedbackToSend, REJECTION_FEEDBACK_MAX } from "../utils/rejection";
import { showsLoadError } from "../utils/loadError";

const detail = (overrides: Record<string, unknown> = {}) => ({
  ...row(),
  events: [],
  contacts: [],
  allowed_next: ["screen", "rejected"],
  suggested_next: ["screen", "rejected"],
  can_undo: true,
  documents: [],
  duplicates: [],
  rejection_feedback: null,
  ...overrides,
});
const rejected = { stage: "rejected", stage_name: "Rejected", stage_kind: "closed" };

/** The quick view of one application, over a mocked API. */
async function open(app: Record<string, unknown>, routes: Record<string, unknown> = {}) {
  const calls = mockApi({
    "/api/v1/workflow": WORKFLOW,
    "/api/v1/agencies": [],
    "/api/v1/applications": [row()],
    "/api/v1/interviews": [],
    "/api/v1/offers": [],
    "/api/v1/todos": [],
    "GET /api/v1/applications/a1": app,
    "/api/v1/health": {},
    ...routes,
  });
  render(<App router={makeRouter(createMemoryHistory({ initialEntries: ["/applications"] }))} />);
  fireEvent.click(await screen.findByText("Contoso"));
  const drawer = await screen.findByRole("dialog", { name: "Application" });
  await within(drawer).findByRole("button", { name: /Move to…/ });
  return { calls, drawer };
}

const writes = (calls: { method: string; path: string; body: unknown }[]) =>
  calls.filter((c) => c.method !== "GET");

async function toRejected(drawer: HTMLElement) {
  fireEvent.click(within(drawer).getByRole("button", { name: /Move to…/ }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Rejected" }));
  return screen.findByRole("dialog", { name: "Move to Rejected" });
}

afterEach(() => vi.unstubAllGlobals());

describe("moving to Rejected", () => {
  it("asks for their feedback, and sends it with the move only once confirmed", async () => {
    const { calls, drawer } = await open(detail(), {
      "POST /api/v1/applications/a1/move": detail({ ...rejected, rejection_feedback: "More Go" }),
    });
    const dialog = await toRejected(drawer);
    expect(within(dialog).getByText("Contoso · Backend Engineer")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("What did they say?"), { target: { value: "More Go" } });
    expect(writes(calls)).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Move to Rejected" }));
    await waitFor(() =>
      expect(writes(calls)).toEqual([
        {
          method: "POST",
          path: "/api/v1/applications/a1/move",
          body: { to_stage: "rejected", note: null, rejection_feedback: "More Go" },
        },
      ]),
    );
  });

  it("leaves the field out when there's nothing to say", async () => {
    const { calls, drawer } = await open(detail(), {
      "POST /api/v1/applications/a1/move": detail(rejected),
    });
    const dialog = await toRejected(drawer);
    fireEvent.click(within(dialog).getByRole("button", { name: "Move to Rejected" }));
    await waitFor(() =>
      expect(writes(calls).map((c) => c.body)).toEqual([{ to_stage: "rejected", note: null }]),
    );
  });

  it("says where the text came from when it was rejected before, and clears it when emptied", async () => {
    const { calls, drawer } = await open(detail({ rejection_feedback: "Earlier" }), {
      "POST /api/v1/applications/a1/move": detail(rejected),
    });
    const dialog = await toRejected(drawer);
    expect(within(dialog).getByText(/^This is what you saved before/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/^Optional/)).toBeNull();
    const box = within(dialog).getByLabelText("What did they say?");
    expect(box).toHaveValue("Earlier");
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move to Rejected" }));
    await waitFor(() => expect(writes(calls)[0]?.body).toMatchObject({ rejection_feedback: "" }));
  });

  it("moves nothing when cancelled", async () => {
    const { calls, drawer } = await open(detail());
    const dialog = await toRejected(drawer);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Move to Rejected" })).toBeNull());
    expect(writes(calls)).toEqual([]);
  });

  it("keeps what you typed when the move fails", async () => {
    const { calls, drawer } = await open(detail()); // the move has no mock: a 404
    const dialog = await toRejected(drawer);
    fireEvent.change(within(dialog).getByLabelText("What did they say?"), { target: { value: "Keep me" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move to Rejected" }));
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeEnabled());
    expect(within(dialog).getByLabelText("What did they say?")).toHaveValue("Keep me");
  });
});

describe("the feedback on an application", () => {
  it("isn't there for one that was never rejected", async () => {
    const { drawer } = await open(detail());
    expect(within(drawer).queryByText("Rejection feedback")).toBeNull();
  });

  it("stays after a reopening, and saves an edit", async () => {
    const { calls, drawer } = await open(detail({ rejection_feedback: "First\n\nSecond" }), {
      "PUT /api/v1/applications/a1/rejection-feedback": detail({ rejection_feedback: "Edited" }),
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Edit feedback" }));
    const dialog = await screen.findByRole("dialog", { name: "Rejection feedback" });
    const box = within(dialog).getByLabelText("What did they say?");
    expect(box).toHaveValue("First\n\nSecond");
    fireEvent.change(box, { target: { value: "Edited" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes(calls).map((c) => c.body)).toEqual([{ feedback: "Edited" }]));
  });

  it("keeps what you typed when the save fails", async () => {
    const { calls, drawer } = await open(detail(rejected)); // the save has no mock: a 404
    fireEvent.click(within(drawer).getByRole("button", { name: "Add feedback" }));
    const dialog = await screen.findByRole("dialog", { name: "Rejection feedback" });
    fireEvent.change(within(dialog).getByLabelText("What did they say?"), { target: { value: "Keep me" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeEnabled());
    expect(within(dialog).getByLabelText("What did they say?")).toHaveValue("Keep me");
  });

  it("says when it's too long instead of cutting it short", async () => {
    const { drawer } = await open(detail(rejected));
    fireEvent.click(within(drawer).getByRole("button", { name: "Add feedback" }));
    const dialog = await screen.findByRole("dialog", { name: "Rejection feedback" });
    expect(within(dialog).queryByText("Empty it to remove it.")).toBeNull(); // nothing to remove
    const box = within(dialog).getByLabelText("What did they say?");
    // An emoji is one character to the server, though two to JavaScript.
    fireEvent.change(box, { target: { value: "🙂".repeat(REJECTION_FEEDBACK_MAX) } });
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeEnabled();
    fireEvent.change(box, { target: { value: "x".repeat(REJECTION_FEEDBACK_MAX + 1) } });
    expect(
      within(dialog).getByText("That's 10,001 characters: the most it can keep is 10,000"),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  });
});

it("sends feedback with a move when there's some, or some to clear", () => {
  expect(feedbackToSend(" As typed \n", null)).toBe(" As typed \n");
  expect(feedbackToSend("", "Earlier")).toBe("");
  expect(feedbackToSend("Earlier", "Earlier")).toBeUndefined(); // unchanged: leave it alone
  expect(feedbackToSend(" ", null)).toBeUndefined();
  expect(feedbackToSend("", undefined)).toBeUndefined(); // an older server
});

it("shows a failed refresh only when there's nothing to keep, or it's deleted", () => {
  const app = { id: "a1" };
  const gone = new ApiError({ detail: "Application not found", code: "application_not_found" });
  expect(showsLoadError(app, null)).toBe(false);
  expect(showsLoadError(app, new TypeError("Failed to fetch"))).toBe(false);
  expect(showsLoadError(undefined, new TypeError("Failed to fetch"))).toBe(true);
  expect(showsLoadError(app, gone)).toBe(true);
});
