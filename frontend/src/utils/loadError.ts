import { ApiError, type ErrorCode } from "../api/client";

const GONE: ErrorCode[] = ["application_not_found", "company_not_found", "agency_not_found"];

/**
 * Whether to show the error instead of the page (or quick view). A refresh that fails keeps what's
 * there, with any dialog open on it and what you've typed; one that finds it deleted says so.
 */
export function showsLoadError(data: unknown, error: unknown): boolean {
  if (!error) return false;
  return !data || (error instanceof ApiError && !!error.code && GONE.includes(error.code));
}
