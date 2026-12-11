// Task 1.2 - the same /health test, now with pass/fail criteria.
//
// Two new concepts, and the difference between them is THE lesson:
//
//   check()    - an assertion about ONE response ("was it right?").
//                Failed checks are COUNTED in the summary but do NOT
//                make the run fail. They answer: is the API behaving?
//
//   thresholds - rules about the METRICS ("was it fast/reliable
//                enough?"). A breached threshold FAILS the whole run
//                (k6 exits with a non-zero code). They answer: should
//                we call this performance acceptable?
//
// p(95) means: 95 percent of requests were faster than this value.
// Task 4.2 replaced the early guess with a deliberate 250 ms tripwire:
// smoke tests gate availability (something answers, correctly and
// fast), not performance budgets - the register in perf/RESULTS.md
// holds every derivation.
//
// Run: k6 run perf/smoke/health.js

import http from "k6/http";
import { check } from "k6";

import { BASE_URL } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    // Task 4.2 - real thresholds. Policy: budget = 1.5x the worst
    // recorded p(95), with the measured ~2.3x ambient-variance factor
    // folded in where only one run exists. Smoke tests use two tripwire
    // tiers instead of per-scenario budgets: 250 ms for reads-only,
    // 750 ms when a login (scrypt) is in the run. This is reads-only.
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<250"],
    // Gate correctness too: a fast 500 with an error body must fail
    // the run, not just the check counter.
    checks: ["rate>0.99"],
  },
};

export default function () {
  const response = http.get(`${BASE_URL}/health`);

  // Checks read like sentences: "status is 200", "body says ok".
  // Both must hold for a smoke test to mean anything: a fast 500
  // with an error body would pass the latency threshold while
  // telling us nothing is actually okay.
  check(response, {
    "status is 200": (r) => r.status === 200,
    "body says ok": (r) => r.json("status") === "ok",
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary.
export function handleSummary(data) {
  return saveSummary(data, "smoke-health");
}
