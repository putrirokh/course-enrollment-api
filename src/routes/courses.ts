// Course endpoints.
//
// Route handler = three steps: (1) validate/parse the request,
// (2) call the store, (3) send a response. Any validation problem
// throws HttpError - the central error handler turns it into JSON.

import { Router } from "express";

import { createCourse, listCourses } from "../data/store";
import { HttpError } from "../errors";
import type { CourseInput, CourseStatus } from "../types";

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

coursesRouter.post("/", (req, res) => {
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
  const courses =
    status === undefined
      ? listCourses()
      : listCourses(status as CourseStatus);
  res.json(courses);
});
