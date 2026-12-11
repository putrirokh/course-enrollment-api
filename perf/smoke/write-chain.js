// Task 1.5 / refactored onto the library in task 2.2 -
// the master smoke test: one full trip through the WRITE path.
//
// The chain, per iteration:
//   create course -> publish it -> create student -> enroll -> cancel
// (the admin login happens ONCE in setup(), like task 1.4).
//
// Why this script matters most: it exercises the business rules on
// their SUCCESS side -
//   rule 8: course creation needs the admin bearer token
//   rule 2: a new course is a draft; publishing is what opens it
//   rules 2+3+4: the first enrollment into a fresh published course
//                with spare capacity is allowed (201, active)
//   rule 5: cancelling succeeds and stamps cancelledAt; the seat frees
//
// Task 2.2: request plumbing (login, createCourse, updateCourse,
// createStudent, enroll, cancelEnrollment, uniqueEmail) comes from
// perf/lib/api.js. This script keeps what makes it a TEST: the checks,
// the groups, and the publish step kept EXPLICIT rather than collapsed
// into createPublishedCourse - hiding rule 2's mechanics would hide
// the point of this script.
//
// Run: k6 run perf/smoke/write-chain.js   (API must be up on the configured base URL)

import { check, group } from "k6";

import {
  cancelEnrollment,
  createCourse,
  createStudent,
  enroll,
  login,
  uniqueEmail,
  updateCourse,
} from "../lib/api.js";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    // Task 4.2 - real thresholds (policy and register: perf/RESULTS.md).
    // Login-touching smoke: 750 ms tier - the single setup login is
    // usually this run's slowest request, so the budget absorbs the
    // scrypt tail (206 ms worst recorded x 2.3 x 1.5 = 711 -> 750).
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<750"],
    checks: ["rate>0.99"],
  },
};

// Runs ONCE.
export function setup() {
  const response = login(ADMIN_EMAIL, ADMIN_PASSWORD);
  check(response, {
    "setup login: status is 200": (r) => r.status === 200,
    "setup login: got an admin token": (r) => r.json("user.role") === "admin",
  });
  return { token: response.json("token") };
}

export default function (data) {
  const token = data.token;

  // --- 1. Create a course (201; always born a draft) -----------------
  let courseId;
  group("1. create course (admin only - rule 8)", () => {
    const response = createCourse(token, {
      title: `Perf chain course ${Date.now()}`,
      capacity: 30,
      description: "Created by the write-chain smoke test",
    });
    check(response, {
      "create course: status is 201": (r) => r.status === 201,
      "create course: starts as a draft (rule 2)": (r) => r.json("status") === "draft",
      "create course: server assigned an id": (r) => typeof r.json("id") === "string",
    });
    courseId = response.json("id");
  });
  if (!courseId) return; // chain guard

  // --- 2. Publish it (200; opens enrollment - rule 2) ----------------
  let published = false;
  group("2. publish the course (rule 2)", () => {
    const response = updateCourse(token, courseId, { status: "published" });
    check(response, {
      "publish: status is 200": (r) => r.status === 200,
      "publish: course is now published": (r) => r.json("status") === "published",
    });
    published = response.json("status") === "published";
  });
  if (!published) return; // chain guard: a draft would 409 the enrollment

  // --- 3. Create a student (201; unique email or 409) ----------------
  let studentId;
  group("3. create student (unique email)", () => {
    const email = uniqueEmail("smoke");
    const response = createStudent("Perf Chain Student", email);
    check(response, {
      "create student: status is 201": (r) => r.status === 201,
      "create student: email stored as sent": (r) => r.json("email") === email,
    });
    studentId = response.json("id");
  });
  if (!studentId) return;

  // --- 4. Enroll (201; active) ---------------------------------------
  let enrollmentId;
  group("4. enroll (rules 2, 3 and 4, success side)", () => {
    const response = enroll(studentId, courseId);
    check(response, {
      "enroll: status is 201": (r) => r.status === 201,
      "enroll: starts active": (r) => r.json("status") === "active",
      "enroll: not cancelled yet": (r) => r.json("cancelledAt") === null,
    });
    enrollmentId = response.json("id");
  });
  if (!enrollmentId) return;

  // --- 5. Cancel (200; one-way active -> cancelled, rule 5) ----------
  group("5. cancel (rule 5 - the seat frees up)", () => {
    const response = cancelEnrollment(enrollmentId);
    check(response, {
      "cancel: status is 200": (r) => r.status === 200,
      "cancel: status is cancelled": (r) => r.json("status") === "cancelled",
      "cancel: cancelledAt is stamped": (r) => typeof r.json("cancelledAt") === "string",
    });
  });
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary.
export function handleSummary(data) {
  return saveSummary(data, "smoke-write-chain");
}
