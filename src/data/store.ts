// The data layer.
//
// Routes and services never touch storage directly - every read and
// write goes through the exported functions below. That one rule is
// why v2's move from in-memory arrays to a real SQLite database is
// a quiet, per-entity migration instead of a rewrite of everything:
// swap the insides of a function, keep its signature, and no caller
// can tell the difference.
//
// Migration status (v2):
// - courses:     SQLite (see db.ts)
// - students:    SQLite (see db.ts)
// - enrollments: still an in-memory array (migrates in Task 5)
//
// The arrays will disappear as each entity moves. Until then the two
// storages coexist inside this file - temporarily, and on purpose:
// each migration step stays small, and every step keeps all tests
// green.

import { randomUUID } from "node:crypto";

import { getDb } from "./db";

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

// ---- Courses -------------------------------------------------------
//
// The first entity migrated to SQLite. These functions behave
// EXACTLY like the array versions they replaced - same signatures,
// same arguments, same return values - which is why no route,
// service, or test needed to change. Callers cannot tell arrays
// from SQL: the data-layer pattern paying off.

/**
 * SQLite returns rows as loose key-value bags (Record<string, ...>).
 * Our column names deliberately match the TypeScript property names
 * (see db.ts), so every row really is a Course - but the compiler
 * cannot verify that across the SQL boundary. The double cast is the
 * one spot where we tell TypeScript "trust us": single source of
 * truth for the column list is the schema in db.ts.
 */
function toCourse(row: Record<string, unknown>): Course {
  return row as unknown as Course;
}

export function createCourse(input: CourseInput): Course {
  const course: Course = {
    id: randomUUID(),
    // New courses always start as drafts - rule 2 ("only published
    // courses accept enrollments") depends on this.
    status: "draft",
    createdAt: new Date().toISOString(),
    ...input,
  };
  // A "prepared statement": the SQL text is fixed, and the values
  // are passed separately - the driver inserts them safely, even if
  // a value contained quotes or SQL keywords. NEVER build SQL by
  // pasting values into the string with ${...}; that is how SQL
  // injection happens.
  getDb()
    .prepare(
      `INSERT INTO courses (id, title, description, capacity, status, createdAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      course.id,
      course.title,
      course.description,
      course.capacity,
      course.status,
      course.createdAt,
    );
  return course;
}

/**
 * List courses, newest last. "ORDER BY rowid" keeps the insertion
 * order of v1's array (rowid is SQLite's automatic row number).
 * Pass a status to filter, e.g. listCourses("published").
 */
export function listCourses(status?: CourseStatus): Course[] {
  const rows =
    status === undefined
      ? getDb().prepare("SELECT * FROM courses ORDER BY rowid").all()
      : getDb()
          .prepare("SELECT * FROM courses WHERE status = ? ORDER BY rowid")
          .all(status);
  return rows.map(toCourse);
}

export function findCourseById(id: string): Course | undefined {
  const row = getDb().prepare("SELECT * FROM courses WHERE id = ?").get(id);
  // .get() returns undefined when no row matched - the same signal
  // v1's array .find() gave, so callers need no changes.
  return row === undefined ? undefined : toCourse(row);
}

/**
 * Apply partial updates. The caller decides WHICH fields may change;
 * the store just applies them. Returns undefined if no course has
 * this id. The SET clause lists only the provided columns, so
 * untouched fields keep their stored values - the SQL equivalent of
 * v1's Object.assign.
 */
export function updateCourse(
  id: string,
  updates: CourseUpdates,
): Course | undefined {
  const columns = Object.keys(updates) as Array<keyof CourseUpdates>;
  if (columns.length > 0) {
    // The column NAMES are safe to interpolate: they come from the
    // keys of a typed object (the route's parser whitelists them),
    // never from user input. The VALUES still go in as ? parameters.
    const setClause = columns.map((column) => `${column} = ?`).join(", ");
    // Object.keys only returns keys that are actually present, so
    // the value cannot be undefined despite what Partial<T> allows.
    const values = columns.map(
      (column) => updates[column] as string | number,
    );
    const result = getDb()
      .prepare(`UPDATE courses SET ${setClause} WHERE id = ?`)
      .run(...values, id);
    // .changes counts the rows the statement touched: 0 means no
    // course has this id.
    if (Number(result.changes) === 0) {
      return undefined;
    }
  }
  // Re-read the stored row so callers see exactly what was saved
  // (and get undefined for an unknown id).
  return findCourseById(id);
}

/** Returns true if something was deleted, false if the id was unknown. */
export function deleteCourseById(id: string): boolean {
  const result = getDb().prepare("DELETE FROM courses WHERE id = ?").run(id);
  return Number(result.changes) > 0;
}

// ---- Students ------------------------------------------------------
//
// The second entity migrated to SQLite (v2, Task 4). Same deal as
// courses: identical function signatures, so no route or test
// needed to change.

/** Same rationale as toCourse above: see that comment. */
function toStudent(row: Record<string, unknown>): Student {
  return row as unknown as Student;
}

export function createStudent(input: StudentInput): Student {
  const student: Student = {
    id: randomUUID(),
    ...input,
  };
  getDb()
    .prepare("INSERT INTO students (id, name, email) VALUES (?, ?, ?)")
    .run(student.id, student.name, student.email);
  return student;
}

export function listStudents(): Student[] {
  // Every SELECT builds a fresh array, so callers can sort it freely -
  // the database cannot be "reordered" through the result.
  return getDb()
    .prepare("SELECT * FROM students ORDER BY rowid")
    .all()
    .map(toStudent);
}

export function findStudentById(id: string): Student | undefined {
  const row = getDb().prepare("SELECT * FROM students WHERE id = ?").get(id);
  return row === undefined ? undefined : toStudent(row);
}

/**
 * Case-insensitive lookup, used to block duplicate sign-up emails.
 * lower() on BOTH sides: the route stores emails already lowercased,
 * but lower(?) also protects against any future caller passing in
 * mixed case - "Ben@x.com" and "ben@x.com" stay the same person.
 */
export function findStudentByEmail(email: string): Student | undefined {
  const row = getDb()
    .prepare("SELECT * FROM students WHERE lower(email) = lower(?)")
    .get(email);
  return row === undefined ? undefined : toStudent(row);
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
  // Courses and students live in SQLite; enrollments are still an
  // array until its migration task lands.
  getDb().exec("DELETE FROM courses; DELETE FROM students;");
  enrollments.length = 0;
}
