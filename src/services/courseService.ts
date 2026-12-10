// The course SERVICE - where the course business rules live.
//
// Same layering as the enrollment service:
//   route   = translate HTTP <-> function calls (no rules here)
//   service = decide whether the action is ALLOWED (the rules)
//   store   = perform the data change (no rules here)
//
// This module is the ONLY code allowed to update courses. Routes and
// tests call these functions; nobody else touches the course store
// for writes.

import {
  countActiveEnrollments,
  updateCourse as updateCourseInStore,
} from "../data/store";
import { HttpError } from "../errors";
import type { Course, CourseUpdates } from "../types";

/**
 * Update a course, enforcing:
 *   - rule 7: the capacity cannot be lowered below the number of
 *     ACTIVE enrollments.
 *
 * Why: capacity is rule 4's ceiling. If it could drop below the
 * current count, the course would sit permanently over-full - rule 4
 * would reject every new enrollment, and nobody could join until the
 * capacity was raised again. (This was the documented v1 limitation.)
 *
 * Setting capacity EQUAL to the active count is allowed: that is
 * exactly "at capacity" - every seat taken, none missing.
 */
export function updateCourse(id: string, updates: CourseUpdates): Course {
  // Rule 7 applies only when capacity is among the changed fields.
  if (updates.capacity !== undefined) {
    const active = countActiveEnrollments(id);
    if (updates.capacity < active) {
      throw new HttpError(
        409,
        `capacity cannot be lower than the ${active} active enrollment(s) in this course`,
      );
    }
  }
  const updated = updateCourseInStore(id, updates);
  if (!updated) {
    // Unreachable from the routes (the PATCH handler checks for a
    // 404 first), but keeps the types honest without a non-null
    // assertion - and gives direct callers, like these unit tests,
    // a sane error too.
    throw new HttpError(404, `course ${id} not found`);
  }
  return updated;
}
