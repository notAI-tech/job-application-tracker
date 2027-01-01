import type { ApplicationDetail } from "../api/client";

/** The one stage feedback goes with, whatever its name or the workflow's other closed stages (the API's REJECTED). */
export const REJECTED = "rejected";

/** The API's limit (REJECTION_FEEDBACK_MAX in schemas.py), in characters. */
export const FEEDBACK_MAX = 10_000;

/** Characters as the API counts them: an emoji is one, not the two `length` says. */
export const feedbackLength = (text: string) => [...text].length;

/** It's at Rejected, or got there by a move that still stands and has been reopened (the API's was_rejected). */
export function wasRejected(app: Pick<ApplicationDetail, "stage" | "events">): boolean {
  if (app.stage === REJECTED) return true;
  const undoOf = (event: ApplicationDetail["events"][number]) =>
    (event.data as { undo_of?: string } | undefined)?.undo_of;
  const undone = new Set(app.events.map(undoOf));
  return app.events.some(
    (ev) =>
      ev.kind === "stage_change" &&
      ev.to_stage === REJECTED &&
      !!ev.from_stage &&
      !undoOf(ev) &&
      !undone.has(ev.id),
  );
}
