// The data layer.
//
// Routes and services never touch storage directly - every read and
// write goes through the exported functions below. That one rule is
// why v2's move from in-memory arrays to a real SQLite database is
// a quiet, per-entity migration instead of a rewrite of everything:
// swap the insides of a function, keep its signature, and no caller
// can tell the difference.
//
// Migration status (v2): COMPLETE.
// - courses:     SQLite
// - students:    SQLite
// - enrollments: SQLite
// The in-memory arrays are gone - every entity now survives restarts.

import { randomBytes, randomUUID } from "node:crypto";

import { getDb } from "./db";

import type {
  Course,
  CourseInput,
  CourseStatus,
  CourseUpdates,
  Enrollment,
  EnrollmentFilter,
  EnrollmentInput,
  Page,
  PageRequest,
  Session,
  Student,
  StudentInput,
  User,
  UserInput,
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
 * List courses, newest last. Two modes (overloads - same function,
 * two call signatures TypeScript picks between):
 * - listCourses(status?)  -> EVERY matching row, as a plain array.
 *   The pre-pagination shape; routes still call this way.
 * - listCourses(status, page) -> ONE page plus the total count of
 *   everything matching (Task 10 wires the routes to this).
 */
export function listCourses(status?: CourseStatus): Course[];
export function listCourses(
  status: CourseStatus | undefined,
  page: PageRequest,
): Page<Course>;
export function listCourses(
  status?: CourseStatus,
  page?: PageRequest,
): Course[] | Page<Course> {
  const where = status === undefined ? "" : " WHERE status = ?";
  const values: string[] = status === undefined ? [] : [status];
  if (page === undefined) {
    const rows = getDb()
      .prepare(`SELECT * FROM courses${where} ORDER BY rowid`)
      .all(...values);
    return rows.map(toCourse);
  }
  // The page itself...
  const rows = getDb()
    .prepare(`SELECT * FROM courses${where} ORDER BY rowid LIMIT ? OFFSET ?`)
    .all(...values, page.limit, page.offset);
  // ...and the count of EVERYTHING matching, so clients can render
  // "page 2 of 3" without fetching everything.
  const countRow = getDb()
    .prepare(`SELECT COUNT(*) AS n FROM courses${where}`)
    .get(...values) as { n: number };
  return { data: rows.map(toCourse), total: Number(countRow.n) };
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

export function listStudents(): Student[];
export function listStudents(page: PageRequest): Page<Student>;
export function listStudents(page?: PageRequest): Student[] | Page<Student> {
  if (page === undefined) {
    // Every SELECT builds a fresh array, so callers can sort it freely -
    // the database cannot be "reordered" through the result.
    return getDb()
      .prepare("SELECT * FROM students ORDER BY rowid")
      .all()
      .map(toStudent);
  }
  const rows = getDb()
    .prepare("SELECT * FROM students ORDER BY rowid LIMIT ? OFFSET ?")
    .all(page.limit, page.offset);
  const countRow = getDb()
    .prepare("SELECT COUNT(*) AS n FROM students")
    .get() as { n: number };
  return { data: rows.map(toStudent), total: Number(countRow.n) };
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

// ---- Users & sessions (v2 auth) -------------------------------------
//
// User accounts and their login sessions. The same rule as everywhere
// else applies: business decisions (who may log in, what a role may
// do) belong to the service - the store just stores.

export function createUser(input: UserInput): User {
  const user: User = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    ...input,
  };
  getDb()
    .prepare(
      `INSERT INTO users (id, name, email, passwordHash, role, createdAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      user.id,
      user.name,
      user.email,
      user.passwordHash,
      user.role,
      user.createdAt,
    );
  return user;
}

export function findUserById(id: string): User | undefined {
  const row = getDb().prepare("SELECT * FROM users WHERE id = ?").get(id);
  return row === undefined ? undefined : (row as unknown as User);
}

/** Case-insensitive lookup, like students: "Ben@x.com" = "ben@x.com". */
export function findUserByEmail(email: string): User | undefined {
  const row = getDb()
    .prepare("SELECT * FROM users WHERE lower(email) = lower(?)")
    .get(email);
  return row === undefined ? undefined : (row as unknown as User);
}

/**
 * Creates a login session for a user and returns it, including the
 * fresh bearer token. The token is 32 crypto-random bytes as hex:
 * nobody can guess or sequence it.
 */
export function createSession(userId: string): Session {
  const session: Session = {
    token: randomBytes(32).toString("hex"),
    userId,
    createdAt: new Date().toISOString(),
  };
  getDb()
    .prepare(
      "INSERT INTO sessions (token, userId, createdAt) VALUES (?, ?, ?)",
    )
    .run(session.token, session.userId, session.createdAt);
  return session;
}

/**
 * Resolves a bearer token to its session AND the user behind it.
 * Two queries instead of one SQL JOIN - clearer, and just as fast
 * at this scale. A session without its user is impossible (foreign
 * key), but the type keeps us honest.
 */
export function findSession(
  token: string,
): { session: Session; user: User } | undefined {
  const row = getDb()
    .prepare("SELECT * FROM sessions WHERE token = ?")
    .get(token);
  if (row === undefined) {
    return undefined;
  }
  const session = row as unknown as Session;
  const user = findUserById(session.userId);
  if (!user) {
    return undefined;
  }
  return { session, user };
}

// ---- Enrollments -----------------------------------------------------
//
// The last entity migrated to SQLite (v2, Task 5). With this, every
// entity lives in the database. The FOREIGN KEY constraints defined
// in db.ts are now live: the database itself rejects an enrollment
// pointing at a nonexistent student or course - a safety net one
// layer BEHIND the service's rule checks.

/** Same rationale as toCourse above: see that comment. */
function toEnrollment(row: Record<string, unknown>): Enrollment {
  return row as unknown as Enrollment;
}

/**
 * Creates an ACTIVE enrollment. IMPORTANT: this function performs no
 * business-rule checks - rules 2, 3 and 4 live in the enrollment
 * service, which is the only code allowed to call this.
 */
export function createEnrollment(input: EnrollmentInput): Enrollment {
  const enrollment: Enrollment = {
    id: randomUUID(),
    status: "active",
    cancelledAt: null,
    createdAt: new Date().toISOString(),
    ...input,
  };
  getDb()
    .prepare(
      `INSERT INTO enrollments (id, studentId, courseId, status, createdAt, cancelledAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      enrollment.id,
      enrollment.studentId,
      enrollment.courseId,
      enrollment.status,
      enrollment.createdAt,
      enrollment.cancelledAt,
    );
  return enrollment;
}

export function findEnrollmentById(id: string): Enrollment | undefined {
  const row = getDb()
    .prepare("SELECT * FROM enrollments WHERE id = ?")
    .get(id);
  return row === undefined ? undefined : toEnrollment(row);
}

/**
 * Cancels an enrollment (rule 5: a cancelled seat frees up).
 * Returns undefined if the id is unknown. Checking whether the
 * enrollment was already cancelled is the service's job.
 * Only the two changing columns are written; .changes tells us
 * whether the id existed at all.
 */
export function cancelEnrollment(id: string): Enrollment | undefined {
  const result = getDb()
    .prepare(
      "UPDATE enrollments SET status = 'cancelled', cancelledAt = ? WHERE id = ?",
    )
    .run(new Date().toISOString(), id);
  return Number(result.changes) === 0 ? undefined : findEnrollmentById(id);
}

/**
 * List enrollments with optional filters, newest last. Two modes,
 * like listCourses: plain array (pre-pagination) or Page with the
 * total match count. Filters and pagination combine.
 */
export function listEnrollments(filter?: EnrollmentFilter): Enrollment[];
export function listEnrollments(
  filter: EnrollmentFilter | undefined,
  page: PageRequest,
): Page<Enrollment>;
export function listEnrollments(
  filter?: EnrollmentFilter,
  page?: PageRequest,
): Enrollment[] | Page<Enrollment> {
  // Build the WHERE clause from whichever filters are present, like
  // the array version's chained ifs did. Column names are fixed
  // strings; the values go in as ? parameters.
  const clauses: string[] = [];
  const values: string[] = [];
  if (filter?.studentId) {
    clauses.push("studentId = ?");
    values.push(filter.studentId);
  }
  if (filter?.courseId) {
    clauses.push("courseId = ?");
    values.push(filter.courseId);
  }
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  if (page === undefined) {
    return getDb()
      .prepare(`SELECT * FROM enrollments${where} ORDER BY rowid`)
      .all(...values)
      .map(toEnrollment);
  }
  const rows = getDb()
    .prepare(`SELECT * FROM enrollments${where} ORDER BY rowid LIMIT ? OFFSET ?`)
    .all(...values, page.limit, page.offset);
  const countRow = getDb()
    .prepare(`SELECT COUNT(*) AS n FROM enrollments${where}`)
    .get(...values) as { n: number };
  return { data: rows.map(toEnrollment), total: Number(countRow.n) };
}

/**
 * The single source of truth for "how full is this course?".
 * One helper, three business rules:
 * - Rule 4: cannot enroll when count >= capacity
 * - Rule 5: cancelled enrollments are NOT counted - their seat is free
 * - Rule 6: a course with count > 0 cannot be deleted
 */
export function countActiveEnrollments(courseId: string): number {
  const row = getDb()
    .prepare(
      "SELECT COUNT(*) AS n FROM enrollments WHERE courseId = ? AND status = 'active'",
    )
    .get(courseId) as { n: number };
  return Number(row.n);
}

/**
 * TEST-ONLY helper: wipes all data so every automated test starts
 * from a clean, predictable state. Never call this from route or
 * service code.
 */
export function resetStore(): void {
  // Children before parents (foreign keys): sessions reference
  // users, enrollments reference students and courses.
  getDb().exec(
    "DELETE FROM sessions; DELETE FROM enrollments; DELETE FROM students; DELETE FROM users; DELETE FROM courses;",
  );
}
