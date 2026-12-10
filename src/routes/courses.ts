// Course endpoints.
//
// Route handler = three steps: (1) validate/parse the request,
// (2) call the store, (3) send a response. Any validation problem
// throws HttpError - the central error handler turns it into JSON.

import { Router } from "express";

import {
  countActiveEnrollments,
  createCourse,
  deleteCourseById,
  findCourseById,
  listCourses,
  listEnrollments,
} from "../data/store";
import { HttpError } from "../errors";
import { requireAdmin } from "../middleware/auth";
import { updateCourse } from "../services/courseService";
import type { CourseInput, CourseStatus, CourseUpdates } from "../types";
import { envelope, parsePagination } from "../utils/pagination";

export const coursesRouter = Router();

/** Validates a course creation payload; throws 400 if it is malformed. */
function parseCourseInput(body: unknown): CourseInput {
  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "request body must be a JSON object");
  }
  const { title, description, capacity } = body as Record<string, unknown>;

  if (typeof title !== "string" || title.trim() === "") {
    throw new HttpError(400, "title is required and must be a non-empty string");
  }
  if (
    typeof capacity !== "number" ||
    !Number.isInteger(capacity) ||
    capacity <= 0
  ) {
    throw new HttpError(
      400,
      "capacity is required and must be a positive integer",
    );
  }
  if (description !== undefined && typeof description !== "string") {
    throw new HttpError(400, "description must be a string");
  }
  return { title: title.trim(), description: description ?? "", capacity };
}

// requireAdmin = rule 8: only admins may create, update or delete
// courses. The middleware runs BEFORE the handler: no token -> 401,
// a student token -> 403, an admin token -> the handler runs.
coursesRouter.post("/", requireAdmin, (req, res) => {
  const input = parseCourseInput(req.body);
  const course = createCourse(input);
  // 201 = "Created". Convention: return the new resource, including
  // its server-assigned id.
  res.status(201).json(course);
});

coursesRouter.get("/", (req, res) => {
  const status = req.query.status;
  if (status !== undefined && status !== "draft" && status !== "published") {
    throw new HttpError(400, "status query must be 'draft' or 'published'");
  }
  // The paginated envelope (v2): { data, pagination }. This is a
  // BREAKING change from v1, which returned a bare array - see the
  // README's API reference for the new shape.
  const page = parsePagination(req.query);
  const result = listCourses(
    status === undefined ? undefined : (status as CourseStatus),
    page,
  );
  res.json(envelope(result, page));
});

/** Validates a partial update; only known fields pass, anything else is a 400. */
function parseCourseUpdates(body: unknown): CourseUpdates {
  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "request body must be a JSON object");
  }
  const { title, description, capacity, status } = body as Record<string, unknown>;
  const updates: CourseUpdates = {};

  if (title !== undefined) {
    if (typeof title !== "string" || title.trim() === "") {
      throw new HttpError(400, "title must be a non-empty string");
    }
    updates.title = title.trim();
  }
  if (description !== undefined) {
    if (typeof description !== "string") {
      throw new HttpError(400, "description must be a string");
    }
    updates.description = description;
  }
  if (capacity !== undefined) {
    if (
      typeof capacity !== "number" ||
      !Number.isInteger(capacity) ||
      capacity <= 0
    ) {
      throw new HttpError(400, "capacity must be a positive integer");
    }
    updates.capacity = capacity;
  }
  if (status !== undefined) {
    if (status !== "draft" && status !== "published") {
      throw new HttpError(400, "status must be 'draft' or 'published'");
    }
    updates.status = status;
  }
  if (Object.keys(updates).length === 0) {
    throw new HttpError(
      400,
      "no updatable fields provided (allowed: title, description, capacity, status)",
    );
  }
  return updates;
}

coursesRouter.get("/:id", (req, res) => {
  const course = findCourseById(req.params.id);
  if (!course) {
    throw new HttpError(404, `course ${req.params.id} not found`);
  }
  res.json(course);
});

// Who is enrolled in this course? Paginated like every list. (Both
// active and cancelled rows - the status field tells clients which
// is which.)
coursesRouter.get("/:id/enrollments", (req, res) => {
  const course = findCourseById(req.params.id);
  if (!course) {
    throw new HttpError(404, `course ${req.params.id} not found`);
  }
  const page = parsePagination(req.query);
  const result = listEnrollments({ courseId: course.id }, page);
  res.json(envelope(result, page));
});

coursesRouter.patch("/:id", requireAdmin, (req, res) => {
  const course = findCourseById(req.params.id);
  if (!course) {
    throw new HttpError(404, `course ${req.params.id} not found`);
  }
  const updates = parseCourseUpdates(req.body);
  // Goes through the course SERVICE now: rule 7 (capacity cannot
  // drop below the active enrollment count) is enforced there, as a
  // 409 before anything is written.
  const updated = updateCourse(course.id, updates);
  res.json(updated);
});

coursesRouter.delete("/:id", requireAdmin, (req, res) => {
  const course = findCourseById(req.params.id);
  if (!course) {
    throw new HttpError(404, `course ${req.params.id} not found`);
  }
  // Rule 6: a course with active enrollments cannot be deleted.
  const active = countActiveEnrollments(course.id);
  if (active > 0) {
    throw new HttpError(
      409,
      `course has ${active} active enrollment(s) and cannot be deleted`,
    );
  }
  deleteCourseById(course.id);
  // 204 = success with NO response body. Nothing to say, so say nothing.
  res.status(204).send();
});
