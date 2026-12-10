// Test helpers: the shared machinery every test suite uses.
//
// The pattern:
// - startTestServer() runs the REAL app on a random free port, so
//   tests never collide with anything (or each other) on port 3000.
// - The axios client is configured with validateStatus: null, which
//   means axios NEVER throws on 4xx/5xx. Tests assert res.status
//   directly - essential, because testing error responses is the
//   whole point of this project.
// - stopTestServer() shuts the server down between test files.
//
// Since v2 auth (rule 8), course management needs an admin:
// - loginAsAdmin(ctx) returns an axios instance whose every request
//   carries the admin's bearer token (a default header, set once).
// - registerStudent(ctx) does the same for a freshly registered
//   student - used to prove 403 (authenticated but not allowed).

import type { Server } from "node:http";

import axios, { type AxiosInstance } from "axios";

import { app } from "../src/app";
import { resetStore } from "../src/data/store";
import { ensureAdminUser } from "../src/services/authService";

export interface TestContext {
  baseUrl: string;
  api: AxiosInstance;
  server: Server;
}

/** Fixed test-admin credentials, created on demand (like the seed does). */
const TEST_ADMIN = {
  email: "admin@test.example",
  password: "admin-test-password",
};

/** Fixed test-student credentials for 403 tests. */
const TEST_STUDENT = {
  name: "Student User",
  email: "student@test.example",
  password: "student-test-pass",
};

/** An axios instance with validateStatus: null (see header comment). */
function client(baseUrl: string, token?: string): AxiosInstance {
  return axios.create({
    baseURL: baseUrl,
    validateStatus: null,
    ...(token === undefined
      ? {}
      : { headers: { Authorization: `Bearer ${token}` } }),
  });
}

export function startTestServer(): Promise<TestContext> {
  return new Promise((resolve, reject) => {
    // Port 0 = "give me any free port". The OS picks one.
    const server = app.listen(0, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("could not determine test server port"));
        return;
      }
      const baseUrl = `http://127.0.0.1:${address.port}`;
      resolve({ baseUrl, api: client(baseUrl), server });
    });
  });
}

export function stopTestServer(ctx: TestContext): Promise<void> {
  return new Promise((resolve) => {
    ctx.server.close(() => resolve());
    // Drop any keep-alive connections so close() finishes instantly.
    ctx.server.closeAllConnections();
  });
}

/**
 * Logs in as the test admin and returns an authenticated axios
 * instance. Every test file calls this once per beforeEach, so each
 * test starts with a fresh admin session token.
 */
export async function loginAsAdmin(ctx: TestContext): Promise<AxiosInstance> {
  // Create the admin account if this fresh store has no such user
  // yet - the exact same mechanism the real seed script uses.
  ensureAdminUser(TEST_ADMIN.email, TEST_ADMIN.password);
  const res = await ctx.api.post("/auth/login", TEST_ADMIN);
  if (res.status !== 200) {
    throw new Error(
      `test admin login failed with status ${res.status}: ${JSON.stringify(res.data)}`,
    );
  }
  return client(ctx.baseUrl, res.data.token);
}

/** Registers a student and returns an authenticated client for them. */
export async function registerStudent(ctx: TestContext): Promise<AxiosInstance> {
  const res = await ctx.api.post("/auth/register", TEST_STUDENT);
  if (res.status !== 201) {
    throw new Error(
      `test student registration failed with status ${res.status}: ${JSON.stringify(res.data)}`,
    );
  }
  return client(ctx.baseUrl, res.data.token);
}

export { resetStore };
