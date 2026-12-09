// The in-memory data layer.
//
// Every piece of project data lives in plain arrays inside this
// module. Nothing else in the codebase touches these arrays
// directly - all reads and writes go through the exported functions
// below. This "data layer" pattern buys us three things:
//
// - Routes stay thin: they only translate HTTP <-> function calls.
// - Business rules (Stage 4) ask the store questions instead of
//   poking at arrays scattered around the codebase.
// - Swapping to a real database later means rewriting THIS file only.
//
// Trade-off to know about: everything here disappears when the
// process restarts. That is exactly what "in-memory storage" means,
// and it is fine for version 1.

import { randomUUID } from "node:crypto";

import type {
  Course,
  CourseInput,
  CourseStatus,
  CourseUpdates,
} from "../types";

const courses: Course[] = [];

export function createCourse(input: CourseInput): Course {
  const course: Course = {
    id: randomUUID(),
    // New courses always start as drafts - rule 2 ("only published
    // courses accept enrollments") depends on this.
    status: "draft",
    createdAt: new Date().toISOString(),
    ...input,
  };
  courses.push(course);
  return course;
}

/**
 * List courses, newest last. Pass a status to filter,
 * e.g. listCourses("published") for the catalog endpoint.
 */
export function listCourses(status?: CourseStatus): Course[] {
  return courses.filter(
    (course) => status === undefined || course.status === status,
  );
}

export function findCourseById(id: string): Course | undefined {
  return courses.find((course) => course.id === id);
}

/**
 * Apply partial updates. The caller decides WHICH fields may change;
 * the store just applies them. Returns undefined if no course has
 * this id.
 */
export function updateCourse(
  id: string,
  updates: CourseUpdates,
): Course | undefined {
  const course = findCourseById(id);
  if (!course) {
    return undefined;
  }
  Object.assign(course, updates);
  return course;
}

/** Returns true if something was deleted, false if the id was unknown. */
export function deleteCourseById(id: string): boolean {
  const index = courses.findIndex((course) => course.id === id);
  if (index === -1) {
    return false;
  }
  courses.splice(index, 1);
  return true;
}
