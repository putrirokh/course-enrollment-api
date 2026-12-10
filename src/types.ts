// Domain types - the vocabulary of the Course Enrollment API.
//
// These interfaces describe the shape of every entity the API works
// with. Because everything is typed here, the compiler catches typos
// like `capacitty` or `status: "publshed"` before the code ever runs.

/** Union literal type: only these two exact strings are legal. */
export type CourseStatus = "draft" | "published";

export type EnrollmentStatus = "active" | "cancelled";

export interface Course {
  id: string;
  title: string;
  description: string;
  /** Maximum number of ACTIVE enrollments (rule 4). */
  capacity: number;
  status: CourseStatus;
  /** ISO 8601 timestamp string, e.g. "2026-12-09T10:00:00.000Z". */
  createdAt: string;
}

export interface Student {
  id: string;
  name: string;
  email: string;
}

export interface Enrollment {
  id: string;
  studentId: string;
  courseId: string;
  status: EnrollmentStatus;
  createdAt: string;
  /** null while the enrollment is active; set when cancelled. */
  cancelledAt: string | null;
}

// ---- Users & sessions (v2 auth) -------------------------------------

export type UserRole = "admin" | "student";

export interface User {
  id: string;
  name: string;
  email: string;
  /**
   * scrypt hash of the password, stored as "salt:hash" hex. NEVER
   * sent to clients - the API speaks PublicUser, defined below.
   */
  passwordHash: string;
  role: UserRole;
  createdAt: string;
}

export interface Session {
  /** 64-char crypto-random hex string; the client's bearer token. */
  token: string;
  userId: string;
  createdAt: string;
}

/** The client-safe shape of a user: everything except the hash. */
export type PublicUser = Omit<User, "passwordHash">;

// ---- Input types --------------------------------------------------
//
// These describe what a CALLER must provide to create an entity.
// The store fills in the rest (id, timestamps, initial status).
// Omit<T, K> builds a new type from T with keys K removed;
// Pick<T, K> keeps only keys K; Partial<T> makes every key optional.

export type CourseInput = Omit<Course, "id" | "status" | "createdAt">;

export type StudentInput = Omit<Student, "id">;

export type EnrollmentInput = Pick<Enrollment, "studentId" | "courseId">;

export type UserInput = Omit<User, "id" | "createdAt">;

/** Fields a caller may change on an existing course. */
export type CourseUpdates = Partial<
  Pick<Course, "title" | "description" | "capacity" | "status">
>;

/** Optional filters for listing enrollments. */
export interface EnrollmentFilter {
  studentId?: string;
  courseId?: string;
}

// ---- Pagination (v2) ------------------------------------------------

/** A validated limit/offset pair for one list request. */
export interface PageRequest {
  /** Max rows on the page - parsePagination caps this at 100. */
  limit: number;
  /** How many rows to skip before the page starts. */
  offset: number;
}

/** One page straight from the store: the slice plus the total match count. */
export interface Page<T> {
  data: T[];
  total: number;
}

/** The API response envelope for list endpoints: the page plus navigation info. */
export interface Paginated<T> {
  data: T[];
  pagination: {
    /** Count of EVERYTHING matching the filters - not just this page. */
    total: number;
    limit: number;
    offset: number;
  };
}
