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
// We assert p(95) < 500 milliseconds - generous on purpose; task 4.2
// replaces these guesses with numbers measured from real baselines.
//
// Run: k6 run perf/smoke/health.js

import http from "k6/http";
import { check } from "k6";

import { BASE_URL } from "../lib/config.js";

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    // Reliability: fewer than 1 in 100 requests may fail (a non-2xx
    // response or a connection error counts as failed).
    http_req_failed: ["rate<0.01"],
    // Speed: 95 percent of requests must finish in under 500 ms.
    http_req_duration: ["p(95)<500"],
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
