/** The stage that takes rejection feedback, by its id, as the server knows it (domain/workflow.py). */
export const REJECTED = "rejected";

/** The most characters the server keeps (REJECTION_FEEDBACK_MAX in api/schemas.py). */
export const REJECTION_FEEDBACK_MAX = 10_000;

/**
 * The feedback to save: what was typed, or "" to clear what was there when the dialog opened.
 * Undefined (nothing changed) leaves it as it is now, even if another tab has saved some since. It
 * also lets an older server, which has no such field and would refuse it, still take the move.
 */
export function feedbackToSend(text: string, before: string | null | undefined): string | undefined {
  if (text === (before ?? "")) return undefined;
  return text.trim() || (before ?? null) !== null ? text : undefined;
}
