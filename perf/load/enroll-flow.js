// Task 3.4 - the showcase: the enroll flow under load.
//
// THE EXPERIMENT. Run this scenario TWICE, without resetting the
// database in between:
//   k6 run perf/load/enroll-flow.js   (fresh table: ~2 enrollments)
//   k6 run perf/load/enroll-flow.js   (same server, table grown by run 1)
// The prediction under test: enrollment latency climbs with table size.
// WHY: the enrollment service asks two questions before inserting -
//   hasActiveEnrollment(studentId, courseId)  - rule 3
//   countActiveEnrollments(courseId)          - rule 4
// and NEITHER query has an index that serves it, so both scan the
// whole enrollments table. The duplicate-email check on the student
// step scans the growing students table too. If the prediction holds,
// run 2 is slower than run 1 by roughly the ratio of table sizes.
//
// EVERY 409 SOURCE IS DESIGNED OUT, so any failure is genuine:
//   rule 2 - setup publishes the course before iterations start
//   rule 3 - every iteration enrolls a fresh student
//   rule 4 - capacity 100000; two runs will not reach it
// Same stage profile as every Phase 3 scenario, so RESULTS.md rows compare.
//
// Run: k6 run perf/load/enroll-flow.js   (API up; see header for the 2-run protocol)

import { check } from "k6";

import {
  createPublishedCourse,
  createStudent,
  enroll,
  login,
  uniqueEmail,
} from "../lib/api.js";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  stages: [
    { duration: "30s", target: 5 },
    { duration: "1m", target: 5 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    // Task 4.2 - real thresholds (policy and register: perf/RESULTS.md).
    // Two runs recorded; the grown-table run is the worst AND already
    // includes the table-growth effect, so no extra variance factor:
    // p(95) 77.76 ms x 1.5 headroom = 117 -> 120.
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<120"],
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

  const courseResponse = createPublishedCourse(token, {
    title: `Enroll flow course ${Date.now()}`,
    capacity: 100000,
    description: "Created by the enroll-flow load test",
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
  return { token, courseId };
}

export default function (data) {
  // Step 1: a fresh student (rule 3 designed out).
  const email = uniqueEmail("enroll");
  const studentResponse = createStudent("Enroll Flow Student", email);
  check(studentResponse, {
    "create student: status is 201": (r) => r.status === 201,
  });
  const studentId = studentResponse.json("id");
  if (!studentId) return; // chain guard

  // Step 2: enroll them (rules 2, 3, 4 - success side).
  const enrollResponse = enroll(studentId, data.courseId);
  check(enrollResponse, {
    "enroll: status is 201": (r) => r.status === 201,
    "enroll: starts active": (r) => r.json("status") === "active",
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary. With one JSON per run, the 2-run
// protocol in this file's header becomes input for perf/compare.js.
export function handleSummary(data) {
  return saveSummary(data, "load-enroll-flow");
}
