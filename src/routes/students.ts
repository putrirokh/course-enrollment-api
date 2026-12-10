// Student endpoints (minimal on purpose: enrollments need a student
// to exist, so we can create and list them).

import { Router } from "express";

import {
  createStudent,
  findStudentByEmail,
  listStudents,
} from "../data/store";
import { HttpError } from "../errors";
import { envelope, parsePagination } from "../utils/pagination";

export const studentsRouter = Router();

function parseStudentInput(body: unknown): { name: string; email: string } {
  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "request body must be a JSON object");
  }
  const { name, email } = body as Record<string, unknown>;

  if (typeof name !== "string" || name.trim() === "") {
    throw new HttpError(400, "name is required and must be a non-empty string");
  }
  // Deliberately simple shape check - a real system would use a
  // fuller email validation (or send a confirmation link instead).
  if (typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email.trim())) {
    throw new HttpError(400, "email is required and must be a valid address");
  }
  return {
    name: name.trim(),
    // Canonical form: lowercased so "Ben@x.com" and "ben@x.com" are
    // recognized as the same address when checking duplicates.
    email: email.trim().toLowerCase(),
  };
}

studentsRouter.post("/", (req, res) => {
  const input = parseStudentInput(req.body);
  // Duplicate email is a CONFLICT with existing data (409), not a
  // malformed request (400): the request itself was well-formed.
  const existing = findStudentByEmail(input.email);
  if (existing) {
    throw new HttpError(
      409,
      `a student with email ${input.email} already exists`,
    );
  }
  const student = createStudent(input);
  res.status(201).json(student);
});

studentsRouter.get("/", (req, res) => {
  const page = parsePagination(req.query);
  res.json(envelope(listStudents(page), page));
});
