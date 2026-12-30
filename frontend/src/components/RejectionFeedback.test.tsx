import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApplicationDetail, ApplicationRow } from "../api/client";
import { mockApi, row } from "../test/mockApi";
import { FEEDBACK_MAX, RejectionFeedbackCard, RejectModal } from "./RejectionFeedback";

const FEEDBACK = "  Strong systems design\n\nWanted more Go.  ";
const MOVE = "POST /api/v1/applications/a1/move";
const PUT = "PUT /api/v1/applications/a1/rejection-feedback";

function renderIn(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MantineProvider>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </MantineProvider>,
  );
}

const app = (overrides: Record<string, unknown> = {}) => row(overrides) as unknown as ApplicationRow;
const detail = (overrides: Record<string, unknown> = {}) => row(overrides) as unknown as ApplicationDetail;
const box = () => screen.findByLabelText<HTMLTextAreaElement>(/What did they say\?/);
const type = async (value: string) => fireEvent.change(await box(), { target: { value } });

afterEach(() => vi.unstubAllGlobals());

describe("moving to Rejected", () => {
  const open = (feedback?: string | null) => {
    const calls = mockApi({ [MOVE]: row({ stage: "rejected" }) });
    const onMoved = vi.fn();
    const onClose = vi.fn();
    renderIn(
      <RejectModal
        app={app({ rejection_feedback: feedback })}
        stage={{ name: "Rejected", shown: "Rejected" }}
        onMoved={onMoved}
        onClose={onClose}
      />,
    );
    const confirm = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Move to Rejected" }));
      await waitFor(() => expect(calls).toHaveLength(1));
      return calls[0]!.body;
    };
    return { calls, confirm, onMoved, onClose };
  };

  it("sends the feedback as written, then closes", async () => {
    const { confirm, onMoved, onClose } = open(null);
    await type(FEEDBACK);
    expect(await confirm()).toEqual({ to_stage: "rejected", note: null, rejection_feedback: FEEDBACK });
    await waitFor(() => expect(onMoved).toHaveBeenCalledOnce());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    ["there's none", null],
    ["an older server doesn't know of any", undefined],
  ])("sends no feedback when it's left empty and %s", async (_name, feedback) => {
    const { confirm } = open(feedback);
    await type(" \n ");
    expect(await confirm()).toEqual({ to_stage: "rejected", note: null });
  });

  it("starts with what's saved, and emptying it clears it", async () => {
    const { confirm } = open("From last time");
    expect(await box()).toHaveValue("From last time");
    await type("");
    expect(await confirm()).toEqual({ to_stage: "rejected", note: null, rejection_feedback: "" });
  });

  it("Cancel moves nothing", async () => {
    const { calls, onClose, onMoved } = open(null);
    await type("Never mind");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onMoved).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("says when it's too long, rather than cutting it short", async () => {
    open(null);
    await type("🙂".repeat(FEEDBACK_MAX)); // counted as the API counts
    expect(screen.getByRole("button", { name: "Move to Rejected" })).toBeEnabled();
    await type("x".repeat(FEEDBACK_MAX + 1));
    expect(screen.getByText("That's too long: 10,000 characters at most.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move to Rejected" })).toBeDisabled();
  });
});

describe("the card", () => {
  it("isn't there for an application with no rejection or feedback", () => {
    renderIn(<RejectionFeedbackCard app={detail()} />);
    expect(screen.queryByText("Rejection feedback")).toBeNull();
  });

  it("adds feedback to a rejected application", async () => {
    const calls = mockApi({ [PUT]: row({ stage: "rejected", rejection_feedback: FEEDBACK }) });
    renderIn(<RejectionFeedbackCard app={detail({ stage: "rejected" })} />);
    fireEvent.click(screen.getByRole("button", { name: "Add feedback" }));
    await type(FEEDBACK);
    fireEvent.click(screen.getByRole("button", { name: "Save feedback" }));
    await waitFor(() => expect(calls[0]?.body).toEqual({ feedback: FEEDBACK }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("still shows it once reopened, and emptying it clears it", async () => {
    const calls = mockApi({ [PUT]: row() });
    renderIn(<RejectionFeedbackCard app={detail({ stage: "screen", rejection_feedback: "Too junior" })} />);
    expect(screen.getByText("Too junior")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit feedback" }));
    expect(await box()).toHaveValue("Too junior");
    await type("  ");
    fireEvent.click(screen.getByRole("button", { name: "Save feedback" }));
    await waitFor(() => expect(calls[0]?.body).toEqual({ feedback: null }));
  });
});
