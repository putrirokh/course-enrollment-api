// Task 1.4 / refactored onto the library in task 2.2 -
// smoke the auth path: log in once, then prove the token works.
//
// New k6 concept here: the LIFECYCLE. setup() runs ONCE per k6 run,
// before any virtual user starts; the default function runs per
// iteration; teardown() (unused) runs once at the end.
//
// Why does login belong in setup()? Because of how this API builds
// sessions: every successful login inserts a PERMANENT row into the
// sessions table (tokens never expire; there is no logout endpoint
// yet - it is on the v3 ideas list). One login per run keeps that
// table clean, and mirrors reality anyway: a real client
// authenticates once, then reuses the token.
//
// Data flow to notice: whatever setup() RETURNS is handed to the
// default function as its first argument - the standard way to carry
// the token from the one-time login into every iteration.
//
// Task 2.2: the request plumbing (login, me) comes from
// perf/lib/api.js; this script keeps only the checks.
//
// Run: k6 run perf/smoke/auth.js   (API must be up on the configured base URL)

import { check } from "k6";

import { login, me } from "../lib/api.js";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    // Task 4.2 - real thresholds (policy and register: perf/RESULTS.md).
    // Login-touching smoke: 750 ms tier = worst recorded single login
    // 206 ms x 2.3 ambient variance x 1.5 headroom = 711 -> 750. With
    // only ~6 requests per run, that one login IS the p(95).
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<750"],
    checks: ["rate>0.99"],
  },
};

// Runs ONCE. If this login fails (admin not seeded? wrong database?),
// the token comes back undefined and every iteration below 401s -
// so the run fails loudly, which is exactly what we want in a smoke test.
export function setup() {
  const response = login(ADMIN_EMAIL, ADMIN_PASSWORD);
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
  const response = me(data.token);
  check(response, {
    "me: status is 200": (r) => r.status === 200,
    "me: returned the admin user": (r) => r.json("role") === "admin",
    "me: email matches the account": (r) => r.json("email") === ADMIN_EMAIL,
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary.
export function handleSummary(data) {
  return saveSummary(data, "smoke-auth");
}
