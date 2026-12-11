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
// The execution metrics live in their OWN module, k6/execution - not in
// the core "k6" module. Importing a missing named export from "k6"
// binds undefined SILENTLY (no import error - attempt 2's lesson).
import { scenario as k6Scenario } from "k6/execution";

import { BASE_URL } from "./config.js";

// Headers for a JSON request, optionally carrying a bearer token and -
// new in task 4.1 - optional TAGS: k6 key-value labels attached to each
// request, e.g. { endpoint: "students-create" }. Tags are how ONE mixed
// scenario reports per-endpoint latency breakdowns (summary lines like
// http_req_duration{endpoint:...}) instead of a blended average that
// can hide a slow operation. Existing callers pass no tags and are
// untouched: the parameter is optional and defaults to nothing.
function jsonHeaders(token, tags) {
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return tags ? { headers, tags } : { headers };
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
// Optional tags parameter (task 4.1) - see jsonHeaders above.
export function createStudent(name, email, tags) {
  return http.post(
    `${BASE_URL}/students`,
    JSON.stringify({ name, email }),
    jsonHeaders(undefined, tags),
  );
}

// POST /enrollments - rules 2-4 decide; success is a 201, active.
export function enroll(studentId, courseId, tags) {
  return http.post(
    `${BASE_URL}/enrollments`,
    JSON.stringify({ studentId, courseId }),
    jsonHeaders(undefined, tags),
  );
}

// POST /enrollments/:id/cancel - one-way; a second cancel is a 409.
export function cancelEnrollment(enrollmentId) {
  return http.post(`${BASE_URL}/enrollments/${enrollmentId}/cancel`, null, jsonHeaders());
}

// ---- Data helpers ----------------------------------------------------------

// An email that can never collide - a promise this file had to EARN.
// History: v1 used Date.now() + __VU + __ITER, and task 3.3's load run
// caught 152 duplicate-email 409s - k6 reuses VU slot numbers across
// stage transitions (with __ITER restarting at 0) and the Windows clock
// repeats within its ~15ms tick. v2 reached for execution.scenario in
// the wrong module and shipped a silently-undefined binding (see the
// import comment above); v3, final: read iterationInTest from
// k6/execution - a counter that increments once per iteration across
// the WHOLE run and never resets - with a random 10^12 fallback for
// init/setup contexts or older builds (collision odds per run: about
// 1 in 10,000; Date.now() still separates runs, since the perf
// database persists between them). A reused email is an instant 409,
// so this helper stays boring-proof.
export function uniqueEmail(prefix) {
  let uniquePart = Math.floor(Math.random() * 1e12);
  try {
    const iteration = k6Scenario.iterationInTest;
    if (typeof iteration === "number") {
      uniquePart = iteration;
    }
  } catch (_err) {
    // Reading execution metrics outside an iteration (init/setup) is
    // not allowed - the random fallback stands.
  }
  return `${prefix}-${Date.now()}-${uniquePart}@test.local`;
}
