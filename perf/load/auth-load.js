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
import { saveSummary } from "../lib/summary.js";

// Concurrency comes from the environment so one script serves both runs.
const VUS = Number(__ENV.VUS || "5");

export const options = {
  stages: [
    { duration: "30s", target: VUS },
    { duration: "1m", target: VUS },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    // Task 4.2 - real thresholds (policy and register: perf/RESULTS.md).
    // TWO gates, because this endpoint is CPU-bound and its latency
    // measures QUEUEING, not cost per login:
    //   duration - worst recorded p(95) 819.28 ms (5 VUs, all queued
    //     behind one core) x 1.5 headroom = 1229 -> 1250;
    //   throughput floor - at least 5 logins/s must survive (recorded:
    //     6.95/s at 5 VUs, 8.21/s at 1 VU). If scrypt ever gets more
    //     expensive, this trips FIRST - and it trips no matter how many
    //     users are thrown at it. That is the point.
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1250"],
    iterations: ["rate>5"],
    checks: ["rate>0.99"],
  },
};

export default function () {
  const response = login(ADMIN_EMAIL, ADMIN_PASSWORD);
  check(response, {
    "login: status is 200": (r) => r.status === 200,
    "login: got a token": (r) => typeof r.json("token") === "string",
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary. The VU count is part of the file
// name so the 5-VU and 1-VU runs stay distinct artifacts.
export function handleSummary(data) {
  return saveSummary(data, `load-auth-load-vus${VUS}`);
}
