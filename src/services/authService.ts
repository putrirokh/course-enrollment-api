// The auth SERVICE - user accounts, password hashing and session
// tokens. This module is the ONLY code that touches passwords.
//
// The pieces, in plain words:
//
// - Hashing: a password is never stored as itself. scrypt (built
//   into Node, no dependency) scrambles it one-way. Login re-scrambles
//   the candidate password and compares - the stored value is never
//   decrypted, because it cannot be.
// - Salt: every hash mixes in random bytes ("salt"), so two users
//   with the SAME password end up with completely different stored
//   hashes. This also defeats precomputed "rainbow table" attacks.
// - timingSafeEqual: a plain string comparison can leak "how many
//   leading characters were right" through HOW LONG it takes.
//   timingSafeEqual always takes the same time, closing that channel.
// - Sessions: a successful login creates a crypto-random token row in
//   the sessions table. The client sends it as
//   "Authorization: Bearer <token>"; we look the token up on every
//   protected request. No JWT library, no stateless magic - just a
//   table, which is why tokens can be listed or revoked later.

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

import {
  createSession,
  createUser,
  findSession,
  findUserByEmail,
} from "../data/store";
import { HttpError } from "../errors";
import type { PublicUser, User } from "../types";

export interface AuthResult {
  /** The bearer token the client sends on protected requests. */
  token: string;
  /** The user, WITHOUT the password hash. */
  user: PublicUser;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

/** One-way scramble: "salt:hash" hex, salt freshly random each time. */
function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

/** Re-scrambles the candidate with the stored salt and compares. */
function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) {
    return false;
  }
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  // Length check first: timingSafeEqual demands equal lengths (and a
  // mismatched length is a wrong password anyway).
  return (
    candidate.length === expected.length && timingSafeEqual(candidate, expected)
  );
}

/** Strips the password hash - the ONE door clients may see users through. */
function toPublic(user: User): PublicUser {
  const { passwordHash: _hash, ...publicUser } = user;
  return publicUser;
}

export function register(input: RegisterInput): AuthResult {
  // Duplicate email is a CONFLICT with existing data (409) - the same
  // reasoning as the students endpoint.
  if (findUserByEmail(input.email)) {
    throw new HttpError(
      409,
      `a user with email ${input.email} already exists`,
    );
  }
  // Self-service registration is always role "student". Admins come
  // from the seed script (see ensureAdminUser) - otherwise anyone
  // could make themselves an admin.
  const user = createUser({
    name: input.name,
    email: input.email,
    passwordHash: hashPassword(input.password),
    role: "student",
  });
  return { token: createSession(user.id).token, user: toPublic(user) };
}

export function login(email: string, password: string): AuthResult {
  // ONE message for "unknown email" and "wrong password". Two
  // different messages would tell an attacker which email addresses
  // actually have accounts.
  const genericFailure = "invalid email or password";
  const user = findUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new HttpError(401, genericFailure);
  }
  return { token: createSession(user.id).token, user: toPublic(user) };
}

/** Resolves a bearer token to the client-safe user, or undefined. */
export function userForToken(token: string): PublicUser | undefined {
  const found = findSession(token);
  return found === undefined ? undefined : toPublic(found.user);
}

/**
 * Seeds the admin account, but ONLY if that email has no user yet -
 * idempotent, so it is safe to run on every server start (the same
 * reasoning as the dev-data seed). Returns whether a user was created.
 */
export function ensureAdminUser(email: string, password: string): boolean {
  if (findUserByEmail(email)) {
    return false;
  }
  createUser({
    name: "Admin",
    email,
    passwordHash: hashPassword(password),
    role: "admin",
  });
  return true;
}
