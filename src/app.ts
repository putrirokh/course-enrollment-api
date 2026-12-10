// The Express application.
//
// Deliberately NO listen() in this file. server.ts owns "start
// listening on a port"; this file only defines WHAT the app does.
// The split lets automated tests import `app` and run it on a
// random port (see test/helpers.ts) without touching the real one.

import express from "express";

import { errorHandler } from "./middleware/errorHandler";
import { authRouter } from "./routes/auth";
import { coursesRouter } from "./routes/courses";
import { enrollmentsRouter } from "./routes/enrollments";
import { healthRouter } from "./routes/health";
import { studentsRouter } from "./routes/students";

export const app = express();

// Middleware: parse JSON request bodies into req.body.
// Without this, req.body is undefined for every POST/PATCH.
app.use(express.json());

// Routes.
app.use("/health", healthRouter);
app.use("/auth", authRouter);
app.use("/courses", coursesRouter);
app.use("/students", studentsRouter);
app.use("/enrollments", enrollmentsRouter);

// JSON response for anything that matched no route - instead of
// Express's default HTML 404 page. Must come after ALL routes.
app.use((_req, res) => {
  res.status(404).json({ error: "not found" });
});

// Central error handler - must be registered LAST.
app.use(errorHandler);
