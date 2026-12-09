// Central error handler - the LAST middleware in the chain.
//
// Express's convention: any middleware/function with exactly four
// parameters is an error handler. When any route throws, Express
// jumps here instead of crashing the process.

import type { NextFunction, Request, Response } from "express";

import { HttpError } from "../errors";

/**
 * body-parser (used by express.json) marks its own errors with a
 * numeric `status` property in the 4xx range - for example a
 * SyntaxError with status 400 when the request body is malformed
 * JSON. Those are CLIENT mistakes and deserve their status code,
 * not a generic 500.
 */
function clientErrorStatus(err: unknown): number | null {
  if (typeof err !== "object" || err === null || !("status" in err)) {
    return null;
  }
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" && status >= 400 && status < 500
    ? status
    : null;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof HttpError) {
    // Expected failure: tell the caller exactly what went wrong.
    res.status(err.status).json({ error: err.message });
    return;
  }

  const status = clientErrorStatus(err);
  if (status !== null) {
    res.status(status).json({ error: "invalid request body" });
    return;
  }

  // Unexpected failure (a bug): log it for ourselves, but send the
  // caller only a generic message - never leak internals.
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
}
