// Health check - lets anyone (and later, monitoring tools) verify
// the API is up. Every serious API has one of these.

import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok" });
});
