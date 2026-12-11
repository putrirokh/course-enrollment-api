// Task 3.3 - write throughput: POST /students under sustained load.
//
// The first WRITE load test - and a scientifically clean one, because
// POST /students has no business rule that can reject a well-formed
// request (the only rejection is a duplicate email, which
// uniqueEmail() makes impossible). Every failure in this scenario is
// therefore GENUINE performance trouble, not a 409 in disguise.
//
// Two mechanisms to watch, straight from the API's implementation:
//
//   1. WRITES SERIALIZE. The API talks to SQLite through ONE
//      synchronous connection on Node's single event loop, so five
//      concurrent writers still execute one insert at a time - they
//      queue at the event loop, not at SQLite. Expect write throughput
//      to plateau near the single-writer rate, not scale with users.
//
//   2. LATENCY SHOULD CLIMB AS THE TABLE GROWS. Before inserting, the
//      route checks for a duplicate email - and that lookup scans the
//      WHOLE students table (no index serves the lower(email) =
//      lower(?) comparison; the UNIQUE index on email cannot be used
//      once a function is applied to the column). This run starts at
//      2 students and ends with tens of thousands - so the duplicate
//      check scans a bigger table every minute the run continues.
//
// Same stage profile as tasks 3.1/3.2, so RESULTS.md rows compare.
//
// Run: k6 run perf/load/students-write.js   (API up; fresh perf DB)

import { check } from "k6";

import { createStudent, uniqueEmail } from "../lib/api.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  stages: [
    { duration: "30s", target: 5 },
    { duration: "1m", target: 5 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    // Task 4.2 - real thresholds (policy and register: perf/RESULTS.md).
    // Two clean runs exist; the slow-machine one already carries the
    // ambient variance, so no extra factor: worst p(95) 89.99 ms
    // x 1.5 headroom = 135 -> 140.
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<140"],
    checks: ["rate>0.99"],
  },
};

export default function () {
  const email = uniqueEmail("load");
  const response = createStudent("Load Test Student", email);
  check(response, {
    "create student: status is 201": (r) => r.status === 201,
    "create student: email stored as sent": (r) => r.json("email") === email,
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary.
export function handleSummary(data) {
  return saveSummary(data, "load-students-write");
}
