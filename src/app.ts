// The Express application.
//
// Deliberately NO listen() in this file. server.ts owns "start
// listening on a port"; this file only defines WHAT the app does.
// The split lets automated tests import `app` and run it on a
// random port (see test/helpers.ts) without touching the real one.

import express from "express";

import { healthRouter } from "./routes/health";

export const app = express();

// Middleware: parse JSON request bodies into req.body.
// Without this, req.body is undefined for every POST/PATCH.
app.use(express.json());

// Routes.
app.use("/health", healthRouter);
