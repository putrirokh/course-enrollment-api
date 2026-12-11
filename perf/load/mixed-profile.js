// Task 4.1 - the realistic mixed profile.
//
// Every Phase 3 scenario isolated ONE operation, which is how you learn
// what each operation costs. Real traffic never isolates anything: at
// any moment some visitors browse lists, a few sign up, and a handful
// enroll. This scenario blends them into ONE run. Each iteration rolls
// weighted dice and plays one role:
//
//   80%  reads        60% GET /courses          (the browse page)
//                     25% GET /courses/:id      (a course page)
//                     15% GET /students         (an admin list view)
//   15%  sign-up        POST /students
//    5%  enroll flow    POST /students + POST /enrollments (2 requests)
//
// THE NEW TOOL THIS TASK ADDS: TAGS. Every request carries a
// machine-readable name - endpoint: courses-list, students-create - and
// k6 reports per-tag sub-metrics such as
// http_req_duration{endpoint:students-create}. That turns the end-of-run
// summary from one blended average into a per-endpoint table. Task 3.5
// showed why this matters: scrypt's ~120ms per login hid completely
// inside averages until we ran logins alone. In a mixed profile nothing
// runs alone, so tags are how each operation stays visible anyway.
//
// The thresholds are per-ENDPOINT on purpose: reads must stay fast even
// while writes churn the tables beneath them. 50ms is roughly 9x the
// measured read baseline (5.5ms p95 in task 3.1), so the budget trips
// only if reads genuinely regress. Writes carry 90ms budgets - sized in
// task 4.2 from the recorded runs (register in perf/RESULTS.md), which
// also keep their per-endpoint stats EXPORTED (v0.50 only exports
// sub-metrics that have thresholds - the first run of this scenario
// proved it).
//
// Honest caveats, written down before the run:
//   - Iteration picks are 80/15/5, but the REQUEST mix is not: an
//     enroll flow sends 2 requests, so requests land near
//     80% reads / 14% sign-ups / 6% enrollments.
//   - Same no-sleep closed model as every Phase 3 scenario: this
//     measures the API's shape under a blended workload, not human
//     browsing rhythm.
//
// Enrollment rules designed out (same as task 3.4):
//   rule 2 - setup publishes the target course before iterations start
//   rule 3 - every enroll flow creates its own fresh student
//   rule 4 - capacity 100000; one run cannot reach it
//
// Run: k6 run perf/load/mixed-profile.js   (API must be up on port 3000)

import http from "k6/http";
import { check } from "k6";

import {
  createPublishedCourse,
  createStudent,
  enroll,
  login,
  uniqueEmail,
} from "../lib/api.js";
import { ADMIN_EMAIL, ADMIN_PASSWORD, BASE_URL } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  stages: [
    { duration: "30s", target: 5 },
    { duration: "1m", target: 5 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    // Task 4.2 - real per-endpoint budgets (register: perf/RESULTS.md).
    // Reads: worst recorded across both runs is 27.66 ms (exploratory
    // run, students-list) x 1.5 = 41.5 -> 45. Writes: effectively one
    // run of write data (25.66 ms) -> x 2.3 ambient variance x 1.5
    // = 88.5 -> 90. The write budgets double as the price of having
    // their stats exported at all (see header note).
    "http_req_duration{endpoint:courses-list}": ["p(95)<45"],
    "http_req_duration{endpoint:courses-detail}": ["p(95)<45"],
    "http_req_duration{endpoint:students-list}": ["p(95)<45"],
    "http_req_duration{endpoint:students-create}": ["p(95)<90"],
    "http_req_duration{endpoint:enroll}": ["p(95)<90"],
    checks: ["rate>0.99"],
  },
};

export function setup() {
  const loginResponse = login(ADMIN_EMAIL, ADMIN_PASSWORD);
  check(loginResponse, {
    "setup login: status is 200": (r) => r.status === 200,
    "setup login: got an admin token": (r) => r.json("user.role") === "admin",
  });
  const token = loginResponse.json("token");

  // One published course for every enroll flow in this run to target.
  const courseResponse = createPublishedCourse(token, {
    title: `Mixed profile course ${Date.now()}`,
    capacity: 100000,
    description: "Created by the mixed-profile load test",
  });
  check(courseResponse, {
    "setup course: status is 201": (r) => r.status === 201,
    "setup course: server assigned an id": (r) => typeof r.json("id") === "string",
  });
  const courseId = courseResponse.json("id");
  if (!courseId) {
    // A run without its course measures nothing - abort loudly.
    throw new Error("setup could not create the published course");
  }
  return { courseId };
}

// The weighted dice roll: Math.random() spans 0..99.999...; the two
// boundaries carve that range into the 80 / 15 / 5 shares.
function pickOperation() {
  const roll = Math.random() * 100;
  if (roll < 80) return "read";
  if (roll < 95) return "sign-up";
  return "enroll-flow";
}

function readSomething(courseId) {
  const roll = Math.random();
  if (roll < 0.6) {
    return http.get(`${BASE_URL}/courses`, {
      tags: { endpoint: "courses-list" },
    });
  }
  if (roll < 0.85) {
    return http.get(`${BASE_URL}/courses/${courseId}`, {
      tags: { endpoint: "courses-detail" },
    });
  }
  return http.get(`${BASE_URL}/students`, {
    tags: { endpoint: "students-list" },
  });
}

export default function (data) {
  const operation = pickOperation();

  if (operation === "read") {
    const response = readSomething(data.courseId);
    check(response, { "read: status is 200": (r) => r.status === 200 });
    return;
  }

  if (operation === "sign-up") {
    const response = createStudent(
      "Mixed Profile Student",
      uniqueEmail("mixed"),
      { endpoint: "students-create" },
    );
    check(response, { "sign-up: student created (201)": (r) => r.status === 201 });
    return;
  }

  // Enroll flow: fresh student first (rule 3), then enroll (rules 2-4).
  // The student step reuses the students-create tag on purpose: it is
  // the SAME endpoint, so its per-endpoint stats accumulate together no
  // matter which story sent the request.
  const studentResponse = createStudent(
    "Mixed Profile Enrollee",
    uniqueEmail("mixed-flow"),
    { endpoint: "students-create" },
  );
  check(studentResponse, {
    "enroll flow: student created (201)": (r) => r.status === 201,
  });
  const studentId = studentResponse.json("id");
  if (!studentId) return; // chain guard

  const enrollResponse = enroll(studentId, data.courseId, { endpoint: "enroll" });
  check(enrollResponse, {
    "enroll flow: enrolled (201)": (r) => r.status === 201,
    "enroll flow: starts active": (r) => r.json("status") === "active",
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary.
export function handleSummary(data) {
  return saveSummary(data, "load-mixed-profile");
}
