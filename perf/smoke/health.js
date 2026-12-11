// Task 1.1 - your first k6 test: "is the API up, and does /health answer?"
//
// Every k6 script has the same two parts:
//
//   1. `options`          - HOW MANY virtual users run, and how many
//                           times. Think of a virtual user (VU) as one
//                           imaginary person endlessly repeating the
//                           function below.
//   2. the default export - WHAT each virtual user does on every
//                           iteration (one trip through the function).
//
// Run it while the API is up:
//   k6 run perf/smoke/health.js
//
// Deliberately minimal for now: the hardcoded URL gets replaced by
// shared configuration in task 2.1, and pass/fail assertions ("checks"
// and "thresholds") arrive in task 1.2. Today's only goal is to run
// the test and learn to read k6's end-of-run summary.

import http from "k6/http";

export const options = {
  vus: 1,        // one virtual user
  iterations: 5, // ...who repeats this script 5 times, in total
};

// The function k6 calls once per iteration.
export default function () {
  http.get("http://localhost:3000/health");
}
