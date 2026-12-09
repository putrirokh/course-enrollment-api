// Central error handler - the LAST middleware in the chain.
//
// Express's convention: any middleware/function with exactly four
// parameters is an error handler. When any route throws, Express
// jumps here instead of crashing the process.

import type { NextFunction, Request, Response } from "express";

import { HttpError } from "../errors";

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

  // Unexpected failure (a bug): log it for ourselves, but send the
  // caller only a generic message - never leak internals.
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
}
