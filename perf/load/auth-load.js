// Task 3.5 - the scrypt surprise: how expensive is login, really?
//
// Task 1.4's smoke run showed one login taking ~200ms while reads took
// ~1ms. This scenario turns that observation into a measurement, and
// the design carries a falsifiable claim:
//
//   Run it at TWO concurrency levels and compare:
//     k6 run -e VUS=5 perf/load/auth-load.js
//     k6 run -e VUS=1 perf/load/auth-load.js
//
//   If five users produce NO MORE logins per second than one, the
//   bottleneck is CPU on the single event loop - not concurrency.
//   That is the signature of CPU-bound work (vs the reads baseline,
//   where 5 users beat 1 by roughly 4x).
//
// WHY login is slow BY DESIGN: the auth service verifies passwords
// with scrypt (Node's built-in scryptSync, freshly salted per hash).
// scrypt is a memory-and-CPU-hard function - the whole point is that
// a guess costs real work, so a leaked password file resists
// brute-forcing. The bill simply arrives on every login.
//
// Side observation built into the test: every successful login
// inserts one PERMANENT row into the sessions table (tokens never
// expire; no logout endpoint exists yet - v3 ideas). This run's
// requests each add a row; a soak test (stretch goal 6.3) would make
// the accumulation visible over time.
//
// Any account works for this test - scrypt's cost depends on its
// algorithm parameters, not on which account logs in - so we use the
// seeded admin credentials from lib/config.js. No setup() needed.
//
// Run: k6 run -e VUS=5 perf/load/auth-load.js   (API up; fresh perf DB)

import { check } from "k6";

import { login } from "../lib/api.js";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "../lib/config.js";

// Concurrency comes from the environment so one script serves both runs.
const VUS = Number(__ENV.VUS || "5");

export const options = {
  stages: [
    { duration: "30s", target: VUS },
    { duration: "1m", target: VUS },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500"],
  },
};

export default function () {
  const response = login(ADMIN_EMAIL, ADMIN_PASSWORD);
  check(response, {
    "login: status is 200": (r) => r.status === 200,
    "login: got a token": (r) => typeof r.json("token") === "string",
  });
}
