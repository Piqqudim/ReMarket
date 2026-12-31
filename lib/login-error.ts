/**
 * Detect the known login-throttling error without exposing raw server errors
 * or treating ordinary credential failures as rate-limit failures.
 */
export function isLoginRateLimitError(error: unknown): boolean {
  let candidate = "";

  if (typeof error === "string") {
    candidate = error;
  } else if (error instanceof Error) {
    candidate = `${error.name} ${error.message}`;
  } else if (typeof error === "object" && error !== null) {
    const value = error as { name?: unknown; message?: unknown };
    candidate = [value.name, value.message]
      .filter((part): part is string => typeof part === "string")
      .join(" ");
  }

  const normalized = candidate.toLowerCase();
  return (
    normalized.includes("toomanyloginattempts") ||
    normalized.includes("too many sign-in attempts") ||
    normalized.includes("too many login attempts") ||
    normalized.includes("rate limit")
  );
}
