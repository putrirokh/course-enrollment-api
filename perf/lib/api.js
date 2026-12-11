// Task 2.2 - the behavior library: every API operation the perf tests
// need, in ONE place.
//
// The same instinct as the API's own src/data/store.ts: when an
// operation lives in exactly one place, every caller gets it right and
// a fix lands everywhere at once. Without this library, three scripts
// would each build their own login request - and the first one to get
// it subtly wrong would waste an afternoon.
//
// Two kinds of functions live here:
//   - request helpers (login, createStudent, ...): send the request,
//     return k6's Response. They deliberately contain NO checks - the
//     calling script decides what correctness looks like and keeps its
//     checks next to its scenario.
//   - data helpers (uniqueEmail): manufacture values the API's rules
//     require - here, an email that can never collide. Making the
//     right thing the easy thing: a reused email is an instant 409.
//
// Notice __VU and __ITER (imported from "k6"): the current virtual
// user's number and the current iteration's number - the standard k6
// ingredients for unique-per-request data.

import http from "k6/http";
import { __ITER, __VU } from "k6";

import { BASE_URL } from "./config.js";

// Headers for a JSON request, optionally carrying a bearer token.
function jsonHeaders(token) {
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return { headers };
}

// ---- Auth --------------------------------------------------------------

// POST /auth/login - returns the Response; token is response.json("token").
export function login(email, password) {
  return http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email, password }),
    jsonHeaders(),
  );
}

// GET /auth/me - who does this token belong to?
export function me(token) {
  return http.get(`${BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ---- Courses -------------------------------------------------------------

// POST /courses (admin token required - rule 8). New courses are drafts.
export function createCourse(token, course) {
  return http.post(`${BASE_URL}/courses`, JSON.stringify(course), jsonHeaders(token));
}

// PATCH /courses/:id - partial update; e.g. { status: "published" }.
export function updateCourse(token, courseId, updates) {
  return http.patch(
    `${BASE_URL}/courses/${courseId}`,
    JSON.stringify(updates),
    jsonHeaders(token),
  );
}

// Convenience for load scenarios: create a course AND publish it in one
// go, so enrollment scenarios do not repeat rule 2's mechanics. Returns
// the CREATE response (it carries the course id). Kept as two explicit
// requests on the wire - the write-chain smoke test does them separately
// on purpose, to check each step.
export function createPublishedCourse(token, course) {
  const response = createCourse(token, course);
  const courseId = response.json("id");
  if (courseId) {
    updateCourse(token, courseId, { status: "published" });
  }
  return response;
}

// ---- Students & enrollments ------------------------------------------------

// POST /students - email MUST be unique or the API answers 409.
export function createStudent(name, email) {
  return http.post(`${BASE_URL}/students`, JSON.stringify({ name, email }), jsonHeaders());
}

// POST /enrollments - rules 2-4 decide; success is a 201, active.
export function enroll(studentId, courseId) {
  return http.post(
    `${BASE_URL}/enrollments`,
    JSON.stringify({ studentId, courseId }),
    jsonHeaders(),
  );
}

// POST /enrollments/:id/cancel - one-way; a second cancel is a 409.
export function cancelEnrollment(enrollmentId) {
  return http.post(`${BASE_URL}/enrollments/${enrollmentId}/cancel`, null, jsonHeaders());
}

// ---- Data helpers ----------------------------------------------------------

// An email that can never collide: Date.now() separates runs (the perf
// database persists between them), __VU and __ITER separate users and
// iterations inside one run. Always create students through this - the
// duplicate-email rule turns a reused email into a 409.
export function uniqueEmail(prefix) {
  return `${prefix}-${Date.now()}-vu${__VU}-it${__ITER}@test.local`;
}
