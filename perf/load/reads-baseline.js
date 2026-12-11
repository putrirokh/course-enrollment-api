// Task 3.1 - the first LOAD test: the baseline for read performance.
//
// SMOKE tests asked "does it work?". LOAD tests ask "how WELL does it
// work under pressure?" - and this scenario produces the yardstick
// every later scenario is compared against.
//
// The profile: stages. Each stage says "move the virtual-user count
// toward TARGET over DURATION":
//   0 -> 5 users over 30s  (the ramp: watch latency as pressure grows)
//   hold 5 users for 1m    (the plateau: the steady-state numbers)
//   5 -> 0 users over 15s  (the ramp-down)
//
// The single most important idea in this script: stages shape only the
// NUMBER OF USERS. Each user then loops the default function as fast
// as the server allows - nobody tells them to slow down. This is the
// standard "closed model" of load testing: pressure comes from
// concurrent users, and throughput is an OUTPUT we measure, not an
// input we choose.
//
// One endpoint only (GET /courses), on purpose: blend endpoints and
// the numbers describe nothing. Phase 3 adds one scenario per behavior.
//
// Task 4.2 turned this recorded baseline into the TIGHTEST gate in the
// suite - this scenario is the yardstick, so its budget is deliberately
// snug (derivation in the register in perf/RESULTS.md).
//
// Run: k6 run perf/load/reads-baseline.js   (API must be up; fresh perf DB)

import http from "k6/http";
import { check } from "k6";

import { BASE_URL } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  stages: [
    { duration: "30s", target: 5 },
    { duration: "1m", target: 5 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    // Task 4.2 - the yardstick gets the tightest gate. One recorded run
    // (3.1: p(95) 5.5 ms) x 2.3 ambient variance x 1.5 headroom = 19,
    // rounded up to 20. On a slow machine day this can trip - rerun
    // before diagnosing; that is the documented caveat, not a bug.
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<20"],
    checks: ["rate>0.99"],
  },
};

export default function () {
  const response = http.get(`${BASE_URL}/courses`);
  check(response, {
    "courses: status is 200": (r) => r.status === 200,
    "courses: data is an array": (r) => Array.isArray(r.json("data")),
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary.
export function handleSummary(data) {
  return saveSummary(data, "load-reads-baseline");
}
