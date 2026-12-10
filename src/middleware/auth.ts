// Auth middlewares - the gatekeepers that run BEFORE a route handler.
//
// A middleware is just a function Express calls with (req, res, next).
// It can inspect the request, attach data to it, and either let the
// request continue (next()) or throw - the central error handler
// turns any HttpError into the right JSON response, exactly like it
// does for route handlers.
//
// The two gates, and the difference between their rejections:
// - 401 "unauthenticated": you have not proven WHO you are (no
//   token, or a token that does not check out).
// - 403 "unauthorized": we know exactly who you are, and you are
//   STILL not allowed (a student attempting an admin action).

import type { NextFunction, Request, Response } from "express";
// ParamsDictionary lives in the core types package, not the top-level
// "express" module - the standard place for these deeper type knobs.
import type { ParamsDictionary } from "express-serve-static-core";

import { HttpError } from "../errors";
import { userForToken } from "../services/authService";
import type { PublicUser } from "../types";

// Teach Express's Request type about the user our middlewares attach.
// (Express has no built-in `user` field; the augmentation is the
// standard way to add one in a type-safe way.)
declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

/** Reads the bearer token out of "Authorization: Bearer <token>". */
export function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    return undefined;
  }
  return header.slice("Bearer ".length);
}

/** Resolves the request's bearer token to a user - or throws 401. */
function authenticate(req: Request): PublicUser {
  const token = bearerToken(req);
  if (token === undefined) {
    // No credentials at all: "who are you?"
    throw new HttpError(401, "missing bearer token");
  }
  const user = userForToken(token);
  if (user === undefined) {
    // Credentials that do not check out: still "who are you?".
    throw new HttpError(401, "invalid or expired token");
  }
  return user;
}

/**
 * Gate for any logged-in user. On success, the user is attached to
 * req.user so handlers (and later middlewares) can use it.
 *
 * Generic in the route's param types: Express 5 infers e.g.
 * { id: string } from a "/:id" path, and a generic middleware keeps
 * that inference intact instead of degrading params to
 * `string | string[]`.
 */
export function requireAuth<P extends ParamsDictionary>(
  req: Request<P>,
  _res: Response,
  next: NextFunction,
): void {
  req.user = authenticate(req);
  next();
}

/**
 * Gate for admins only - rule 8 ("only admins may create, update or
 * delete courses"). A valid STUDENT token gets 403: authenticated,
 * but not allowed. Generic for the same reason as requireAuth.
 */
export function requireAdmin<P extends ParamsDictionary>(
  req: Request<P>,
  _res: Response,
  next: NextFunction,
): void {
  const user = authenticate(req);
  if (user.role !== "admin") {
    throw new HttpError(403, "admin role required for this action");
  }
  req.user = user;
  next();
}
