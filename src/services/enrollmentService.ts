// The enrollment SERVICE - where the business rules live.
//
// A "service" sits between routes and the data store:
//   route     = translate HTTP <-> function calls (no rules here)
//   service   = decide whether the action is ALLOWED (the rules)
//   store     = perform the data change (no rules here)
//
// This module is the ONLY code allowed to create or cancel
// enrollments. Routes and tests call these functions; nobody else
// touches the enrollment store directly.

import {
  cancelEnrollment,
  countActiveEnrollments,
  createEnrollment,
  findCourseById,
  findEnrollmentById,
  findStudentById,
  hasActiveEnrollment,
} from "../data/store";
import { HttpError } from "../errors";
import type { Enrollment } from "../types";

/**
 * Enroll a student in a course, enforcing:
 *   - rule 2: the course must be published
 *   - rule 3: no second ACTIVE enrollment for the same student+course
 *   - rule 4: the course must not be over capacity
 *
 * The checks run in "cheap and specific first" order: unknown ids are
 * 404s ("who?"), state conflicts are 409s ("can't do that now").
 */
export function enroll(studentId: string, courseId: string): Enrollment {
  const student = findStudentById(studentId);
  if (!student) {
    throw new HttpError(404, `student ${studentId} not found`);
  }
  const course = findCourseById(courseId);
  if (!course) {
    throw new HttpError(404, `course ${courseId} not found`);
  }

  // Rule 2.
  if (course.status !== "published") {
    throw new HttpError(
      409,
      `course is not open for enrollment (status: ${course.status})`,
    );
  }

  // Rule 3: a CANCELLED enrollment does not block re-enrollment, so
  // the question is exactly "is there an ACTIVE row for this pair?".
  // Rule checks must see the whole truth - never a page of it -
  // which is why the store answers with a dedicated boolean query.
  if (hasActiveEnrollment(studentId, courseId)) {
    throw new HttpError(
      409,
      "student already has an active enrollment in this course",
    );
  }

  // Rules 4 + 5: countActiveEnrollments ignores cancelled rows, so a
  // cancelled seat is automatically free again.
  if (countActiveEnrollments(courseId) >= course.capacity) {
    throw new HttpError(409, "course is at full capacity");
  }

  return createEnrollment({ studentId, courseId });
}

/**
 * Cancel an enrollment (rule 5: the seat frees up). Cancellation is
 * a one-way street: active -> cancelled, never backwards. To come
 * back, the student enrolls again (a NEW active enrollment).
 */
export function cancel(id: string): Enrollment {
  const enrollment = findEnrollmentById(id);
  if (!enrollment) {
    throw new HttpError(404, `enrollment ${id} not found`);
  }
  if (enrollment.status === "cancelled") {
    throw new HttpError(409, "enrollment is already cancelled");
  }
  const cancelled = cancelEnrollment(id);
  if (!cancelled) {
    // Unreachable (we found it above), but keeps the types honest
    // without a non-null assertion.
    throw new HttpError(404, `enrollment ${id} not found`);
  }
  return cancelled;
}
