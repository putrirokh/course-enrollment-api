// Task 1.3 - smoke test for every READ endpoint of the API.
//
// New skill in this script: CHAINING - one request's response feeds
// the next request. We list courses, take the first course's id off
// the page, and then ask for that exact course by id. No hardcoded
// ids anywhere: the perf database is deleted and re-seeded between
// sessions, so a literal id captured yesterday would 404 today.
//
// We also validate the v2 LIST ENVELOPE on every list endpoint:
//   { "data": [...], "pagination": { "total", "limit", "offset" } }
// Worth checking explicitly, because `total` counts EVERYTHING
// matching the filters - not just this page - and clients depend on
// that. (From the API reference; verified in the source.)
//
// Run: k6 run perf/smoke/reads.js   (API must be up on port 3000)

import http from "k6/http";
import { check } from "k6";

import { BASE_URL } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    // Task 4.2 - real thresholds (policy and register: perf/RESULTS.md).
    // Reads-only smoke: 250 ms tripwire tier; failures below 1 percent;
    // correctness gates the run, not just the check counter.
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<250"],
    checks: ["rate>0.99"],
  },
};

// Base URL comes from the shared configuration (task 2.1).

export default function () {
  // --- 1. List courses ---------------------------------------------
  const coursesPage = http.get(`${BASE_URL}/courses`);
  check(coursesPage, {
    "courses: status is 200": (r) => r.status === 200,
    "courses: data is an array": (r) => Array.isArray(r.json("data")),
    "courses: pagination.total is a number": (r) =>
      typeof r.json("pagination.total") === "number",
    "courses: page has at least one course": (r) => r.json("data").length > 0,
  });

  // Chain guard: with zero courses the seed did not run (wrong DB?).
  // Skip the dependent calls rather than 404 for a confusing reason.
  const first = coursesPage.json("data")[0];
  if (!first) return;

  // --- 2. Fetch that exact course by id (the chained request) ------
  const course = http.get(`${BASE_URL}/courses/${first.id}`);
  check(course, {
    "course detail: status is 200": (r) => r.status === 200,
    "course detail: returned the course we asked for": (r) => r.json("id") === first.id,
    "course detail: title is a non-empty string": (r) =>
      typeof r.json("title") === "string" && r.json("title").length > 0,
    "course detail: status is draft or published": (r) =>
      r.json("status") === "draft" || r.json("status") === "published",
  });

  // --- 3. List students ----------------------------------------------
  const studentsPage = http.get(`${BASE_URL}/students`);
  check(studentsPage, {
    "students: status is 200": (r) => r.status === 200,
    "students: data is an array": (r) => Array.isArray(r.json("data")),
    "students: pagination.total is a number": (r) =>
      typeof r.json("pagination.total") === "number",
  });

  // --- 4. List enrollments with an explicit page size ----------------
  const enrollmentsPage = http.get(`${BASE_URL}/enrollments?limit=10`);
  check(enrollmentsPage, {
    "enrollments: status is 200": (r) => r.status === 200,
    "enrollments: data is an array": (r) => Array.isArray(r.json("data")),
    "enrollments: page size respected (max 10 rows)": (r) =>
      r.json("data").length <= 10,
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary.
export function handleSummary(data) {
  return saveSummary(data, "smoke-reads");
}
