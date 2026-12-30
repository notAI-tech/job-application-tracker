/** The stage that takes rejection feedback, by its id, as the server knows it (domain/workflow.py). */
export const REJECTED = "rejected";

/** The most characters the server keeps (REJECTION_FEEDBACK_MAX in api/schemas.py). */
export const REJECTION_FEEDBACK_MAX = 10_000;

/**
 * The feedback to send with a move to Rejected: what was typed, or "" to clear what's there.
 * Undefined (nothing typed, nothing there) leaves it out, so an older server, which has no such
 * field and would refuse it, still takes the move.
 */
export function feedbackToSend(text: string, existing: string | null | undefined): string | undefined {
  return text.trim() || (existing ?? null) !== null ? text : undefined;
}
