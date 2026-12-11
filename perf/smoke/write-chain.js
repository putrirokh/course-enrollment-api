// Task 1.5 - the master smoke test: one full trip through the WRITE path.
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
// If this passes, the data design behind every Phase 3 write scenario
// is correct - those scenarios are rearrangements of these exact steps.
//
// New tools in this script:
//   group()             - names a block of requests so the summary
//                         shows chapters (like the setup section did).
//   Date.now() + __ITER - builds an email unique across runs AND
//                         iterations; a duplicate email is a 409.
//   chain guards        - if a step does not yield the id the next
//                         step needs, we stop instead of 404ing for a
//                         confusing reason (same idea as task 1.3).
//
// Run: k6 run perf/smoke/write-chain.js   (API must be up on port 3000)

import http from "k6/http";
import { check, group } from "k6";

import { ADMIN_EMAIL, ADMIN_PASSWORD, BASE_URL } from "../lib/config.js";

export const options = {
  vus: 1,
  iterations: 5,
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500"],
  },
};

// Configuration from perf/lib/config.js (task 2.1).
const ADMIN = { email: ADMIN_EMAIL, password: ADMIN_PASSWORD };

// Convenience: headers for a JSON request, optionally carrying the token.
function jsonHeaders(token) {
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return { headers };
}

export function setup() {
  const login = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify(ADMIN),
    jsonHeaders(),
  );
  check(login, {
    "setup login: status is 200": (r) => r.status === 200,
    "setup login: got an admin token": (r) => r.json("user.role") === "admin",
  });
  return { token: login.json("token") };
}

export default function (data) {
  const token = data.token;

  // --- 1. Create a course (201; always born a draft) -----------------
  let courseId;
  group("1. create course (admin only - rule 8)", () => {
    const response = http.post(
      `${BASE_URL}/courses`,
      JSON.stringify({
        title: `Perf chain course ${Date.now()}`,
        capacity: 30,
        description: "Created by the write-chain smoke test",
      }),
      jsonHeaders(token),
    );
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
    const response = http.patch(
      `${BASE_URL}/courses/${courseId}`,
      JSON.stringify({ status: "published" }),
      jsonHeaders(token),
    );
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
    const email = `smoke-${Date.now()}-${__ITER}@test.local`;
    const response = http.post(
      `${BASE_URL}/students`,
      JSON.stringify({ name: "Perf Chain Student", email }),
      jsonHeaders(),
    );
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
    const response = http.post(
      `${BASE_URL}/enrollments`,
      JSON.stringify({ studentId, courseId }),
      jsonHeaders(),
    );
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
    const response = http.post(
      `${BASE_URL}/enrollments/${enrollmentId}/cancel`,
      null,
      jsonHeaders(),
    );
    check(response, {
      "cancel: status is 200": (r) => r.status === 200,
      "cancel: status is cancelled": (r) => r.json("status") === "cancelled",
      "cancel: cancelledAt is stamped": (r) => typeof r.json("cancelledAt") === "string",
    });
  });
}
