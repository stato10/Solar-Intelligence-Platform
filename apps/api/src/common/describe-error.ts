/**
 * One-line description of a thrown value for logs. Provider adapters throw a
 * plain AdapterErrorPayload object, not an Error, so read its fields too.
 */
export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const { statusCode, message } = error as { statusCode?: unknown; message?: unknown };
    const parts = [typeof statusCode === "number" ? `HTTP ${statusCode}` : null, typeof message === "string" ? message : null];
    const text = parts.filter((p): p is string => p !== null).join(" ");
    if (text) return text;
  }
  return "unknown error";
}
