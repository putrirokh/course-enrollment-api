// Auth endpoints: POST /auth/register, POST /auth/login, GET /auth/me.
//
// Route handler = validate the request shape, call the service, send
// the response. Shape validation lives here (400s); decisions about
// accounts (duplicate email, password correctness) live in the auth
// service (409/401).

import { Router, type Request } from "express";

import { HttpError } from "../errors";
import { login, register, userForToken } from "../services/authService";

export const authRouter = Router();

/** Like the students endpoint: trim, lowercase the email, validate. */
function parseRegisterInput(
  body: unknown,
): { name: string; email: string; password: string } {
  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "request body must be a JSON object");
  }
  const { name, email, password } = body as Record<string, unknown>;

  if (typeof name !== "string" || name.trim() === "") {
    throw new HttpError(400, "name is required and must be a non-empty string");
  }
  if (typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email.trim())) {
    throw new HttpError(400, "email is required and must be a valid address");
  }
  // A minimum length is the cheapest defense against trivially
  // guessable passwords. The password itself is NOT trimmed - spaces
  // may be part of it.
  if (typeof password !== "string" || password.length < 8) {
    throw new HttpError(400, "password is required and must be at least 8 characters");
  }
  return { name: name.trim(), email: email.trim().toLowerCase(), password };
}

authRouter.post("/register", (req, res) => {
  const input = parseRegisterInput(req.body);
  const result = register(input);
  // 201: a user account (and its first session) was created.
  res.status(201).json(result);
});

function parseLoginInput(body: unknown): { email: string; password: string } {
  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "request body must be a JSON object");
  }
  const { email, password } = body as Record<string, unknown>;
  // Login cares less about SHAPE and more about CORRECTNESS: short
  // passwords are allowed here - they simply will not match.
  if (typeof email !== "string" || email.trim() === "") {
    throw new HttpError(400, "email is required");
  }
  if (typeof password !== "string" || password === "") {
    throw new HttpError(400, "password is required");
  }
  return { email: email.trim().toLowerCase(), password };
}

authRouter.post("/login", (req, res) => {
  const input = parseLoginInput(req.body);
  res.json(login(input.email, input.password));
});

/** Reads the bearer token from "Authorization: Bearer <token>". */
function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    return undefined;
  }
  return header.slice("Bearer ".length);
}

authRouter.get("/me", (req, res) => {
  const token = bearerToken(req);
  if (token === undefined) {
    // 401 = "who are you?" - no credentials were given at all.
    throw new HttpError(401, "missing bearer token");
  }
  const user = userForToken(token);
  if (user === undefined) {
    // Also 401: credentials were given but do not check out. (403
    // would mean "I know you, but you may not" - not the case here.)
    throw new HttpError(401, "invalid or expired token");
  }
  res.json(user);
});
