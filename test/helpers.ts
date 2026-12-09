// Test helpers: the shared machinery every test suite uses.
//
// The pattern:
// - startTestServer() runs the REAL app on a random free port, so
//   tests never collide with anything (or each other) on port 3000.
// - The axios client is configured with validateStatus: null, which
//   means axios NEVER throws on 4xx/5xx. Tests assert res.status
//   directly - essential, because testing error responses is the
//   whole point of this project.
// - stopTestServer() shuts the server down between test files.

import type { Server } from "node:http";

import axios, { type AxiosInstance } from "axios";

import { app } from "../src/app";
import { resetStore } from "../src/data/store";

export interface TestContext {
  baseUrl: string;
  api: AxiosInstance;
  server: Server;
}

export function startTestServer(): Promise<TestContext> {
  return new Promise((resolve, reject) => {
    // Port 0 = "give me any free port". The OS picks one.
    const server = app.listen(0, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("could not determine test server port"));
        return;
      }
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const api = axios.create({ baseURL: baseUrl, validateStatus: null });
      resolve({ baseUrl, api, server });
    });
  });
}

export function stopTestServer(ctx: TestContext): Promise<void> {
  return new Promise((resolve) => {
    ctx.server.close(() => resolve());
    // Drop any keep-alive connections so close() finishes instantly.
    ctx.server.closeAllConnections();
  });
}

export { resetStore };
