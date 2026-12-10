// Enrollment endpoints.
//
// All rule enforcement lives in the enrollment service - this file
// only parses the request, calls the service, and maps the answer
// to HTTP. Notice how thin these handlers are; that is the point.

import { Router } from "express";

import { listEnrollments } from "../data/store";
import { HttpError } from "../errors";
import type { EnrollmentFilter } from "../types";
import { cancel, enroll } from "../services/enrollmentService";
import { envelope, parsePagination } from "../utils/pagination";

export const enrollmentsRouter = Router();

enrollmentsRouter.post("/", (req, res) => {
  if (typeof req.body !== "object" || req.body === null) {
    throw new HttpError(400, "request body must be a JSON object");
  }
  const { studentId, courseId } = req.body as Record<string, unknown>;
  if (typeof studentId !== "string" || studentId === "") {
    throw new HttpError(
      400,
      "studentId is required and must be a non-empty string",
    );
  }
  if (typeof courseId !== "string" || courseId === "") {
    throw new HttpError(
      400,
      "courseId is required and must be a non-empty string",
    );
  }
  const enrollment = enroll(studentId, courseId);
  res.status(201).json(enrollment);
});

// POST (not DELETE) on purpose: cancelling keeps the enrollment in
// history with status "cancelled" - nothing is erased.
enrollmentsRouter.post("/:id/cancel", (req, res) => {
  const enrollment = cancel(req.params.id);
  res.json(enrollment);
});

// Listing with optional filters, paginated like every list (v2
// envelope: { data, pagination }). An empty page is a valid 200 - it
// answers the question, it is not an error.
enrollmentsRouter.get("/", (req, res) => {
  const filter: EnrollmentFilter = {};
  // Express 5's simple query parser: values are strings or undefined.
  const { studentId, courseId } = req.query;
  if (typeof studentId === "string") {
    filter.studentId = studentId;
  }
  if (typeof courseId === "string") {
    filter.courseId = courseId;
  }
  const page = parsePagination(req.query);
  const result = listEnrollments(filter, page);
  res.json(envelope(result, page));
});
