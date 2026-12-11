// Task 1.4 - smoke the auth path: log in once, then prove the token works.
//
// New k6 concept: the LIFECYCLE. setup() runs ONCE per k6 run, before
// any virtual user starts; the default function then runs per
// iteration, and teardown() (unused here) runs once at the end.
//
// Why does login belong in setup()? Because of how this API builds
// sessions: every successful login or register inserts a PERMANENT
// row into the sessions table (tokens never expire; there is no
// logout endpoint yet - it is on the v3 ideas list). Logging in once
// per run instead of once per iteration keeps that table clean, and
// mirrors reality anyway: a real client authenticates once, then
// reuses the token.
//
// Data flow to notice: whatever setup() RETURNS is handed to the
// default function as its first argument. That is the standard way
// to carry the token from the one-time login into every iteration.
//
// Run: k6 run perf/smoke/auth.js   (API must be up on port 3000)

import http from "k6/http";
import { check } from "k6";

import { ADMIN_EMAIL, ADMIN_PASSWORD, BASE_URL } from "../lib/config.js";

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500"],
  },
};

// Configuration from perf/lib/config.js (task 2.1): the base URL and
// the seeded admin credentials, each overridable via the k6
// environment (BASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD).
const ADMIN = { email: ADMIN_EMAIL, password: ADMIN_PASSWORD };

// Runs ONCE. If this login fails (admin not seeded? wrong database?),
// the token comes back undefined and every iteration below 401s -
// so the run fails loudly, which is exactly what we want in a smoke test.
export function setup() {
  const response = http.post(`${BASE_URL}/auth/login`, JSON.stringify(ADMIN), {
    headers: { "Content-Type": "application/json" },
  });
  check(response, {
    "setup login: status is 200": (r) => r.status === 200,
    "setup login: got a token": (r) =>
      typeof r.json("token") === "string" && r.json("token").length > 0,
    "setup login: user is admin": (r) => r.json("user.role") === "admin",
  });
  return { token: response.json("token") };
}

// Runs per iteration; data is setup()'s return value.
export default function (data) {
  const me = http.get(`${BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${data.token}` },
  });
  check(me, {
    "me: status is 200": (r) => r.status === 200,
    "me: returned the admin user": (r) => r.json("role") === "admin",
    "me: email matches the account": (r) => r.json("email") === ADMIN.email,
  });
}
