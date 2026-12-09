// Smoke test: proves the whole test pipeline works - Mocha runs TS
// files, the helper starts the real app, axios talks to it over HTTP.

import { expect } from "chai";

import {
  startTestServer,
  stopTestServer,
  type TestContext,
} from "../helpers";

describe("GET /health", () => {
  let ctx: TestContext;

  before(async () => {
    ctx = await startTestServer();
  });

  after(async () => {
    await stopTestServer(ctx);
  });

  it("responds 200 with ok status", async () => {
    const res = await ctx.api.get("/health");
    expect(res.status).to.equal(200);
    expect(res.data).to.deep.equal({ status: "ok" });
  });
});
