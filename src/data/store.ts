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
  Enrollment,
  EnrollmentFilter,
  EnrollmentInput,
  Student,
  StudentInput,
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

// ---- Students ------------------------------------------------------

const students: Student[] = [];

export function createStudent(input: StudentInput): Student {
  const student: Student = {
    id: randomUUID(),
    ...input,
  };
  students.push(student);
  return student;
}

export function listStudents(): Student[] {
  // A copy - callers can sort it, but cannot reorder OUR array.
  return [...students];
}

export function findStudentById(id: string): Student | undefined {
  return students.find((student) => student.id === id);
}

/** Case-insensitive lookup, used to block duplicate sign-up emails. */
export function findStudentByEmail(email: string): Student | undefined {
  return students.find(
    (student) => student.email.toLowerCase() === email.toLowerCase(),
  );
}

// ---- Enrollments -----------------------------------------------------

const enrollments: Enrollment[] = [];

/**
 * Creates an ACTIVE enrollment. IMPORTANT: this function performs no
 * business-rule checks - rules 2, 3 and 4 live in the enrollment
 * service (Stage 4), which is the only code allowed to call this.
 */
export function createEnrollment(input: EnrollmentInput): Enrollment {
  const enrollment: Enrollment = {
    id: randomUUID(),
    status: "active",
    cancelledAt: null,
    createdAt: new Date().toISOString(),
    ...input,
  };
  enrollments.push(enrollment);
  return enrollment;
}

export function findEnrollmentById(id: string): Enrollment | undefined {
  return enrollments.find((enrollment) => enrollment.id === id);
}

/**
 * Cancels an enrollment (rule 5: a cancelled seat frees up).
 * Returns undefined if the id is unknown. Checking whether the
 * enrollment was already cancelled is the service's job.
 */
export function cancelEnrollment(id: string): Enrollment | undefined {
  const enrollment = findEnrollmentById(id);
  if (!enrollment) {
    return undefined;
  }
  enrollment.status = "cancelled";
  enrollment.cancelledAt = new Date().toISOString();
  return enrollment;
}

export function listEnrollments(filter?: EnrollmentFilter): Enrollment[] {
  return enrollments.filter((enrollment) => {
    if (filter?.studentId && enrollment.studentId !== filter.studentId) {
      return false;
    }
    if (filter?.courseId && enrollment.courseId !== filter.courseId) {
      return false;
    }
    return true;
  });
}

/**
 * The single source of truth for "how full is this course?".
 * One helper, three business rules:
 * - Rule 4: cannot enroll when count >= capacity
 * - Rule 5: cancelled enrollments are NOT counted - their seat is free
 * - Rule 6: a course with count > 0 cannot be deleted
 */
export function countActiveEnrollments(courseId: string): number {
  return enrollments.filter(
    (enrollment) =>
      enrollment.courseId === courseId && enrollment.status === "active",
  ).length;
}

/**
 * TEST-ONLY helper: wipes all data so every automated test starts
 * from a clean, predictable state. Never call this from route or
 * service code.
 */
export function resetStore(): void {
  courses.length = 0;
  students.length = 0;
  enrollments.length = 0;
}
