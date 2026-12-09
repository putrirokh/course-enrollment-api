// Endpoint tests for /courses.
//
// These are INTEGRATION tests: real app, real HTTP via axios. Each
// test follows Arrange-Act-Assert:
//   1. Arrange - reset the store (beforeEach) and create fixtures
//   2. Act     - make ONE request
//   3. Assert  - status code AND response body

import { expect } from "chai";

import {
  resetStore,
  startTestServer,
  stopTestServer,
  type TestContext,
} from "./helpers";

describe("courses endpoints", () => {
  let ctx: TestContext;

  before(async () => {
    ctx = await startTestServer();
  });

  after(async () => {
    await stopTestServer(ctx);
  });

  beforeEach(() => {
    resetStore();
  });

  describe("POST /courses", () => {
    it("creates a course: 201, draft status, server-assigned id", async () => {
      const res = await ctx.api.post("/courses", {
        title: "Intro to SQL",
        description: "Databases from scratch",
        capacity: 20,
      });
      expect(res.status).to.equal(201);
      expect(res.data).to.include({
        title: "Intro to SQL",
        description: "Databases from scratch",
        capacity: 20,
        status: "draft",
      });
      expect(res.data.id).to.be.a("string").and.not.be.empty;
      expect(res.data.createdAt).to.match(/^\d{4}-\d{2}-\d{2}T/);
    });

    it("defaults description to an empty string", async () => {
      const res = await ctx.api.post("/courses", { title: "Only title", capacity: 5 });
      expect(res.status).to.equal(201);
      expect(res.data.description).to.equal("");
    });

    it("rejects a missing title with 400", async () => {
      const res = await ctx.api.post("/courses", { capacity: 20 });
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/title/i);
    });

    it("rejects capacity 0 with 400", async () => {
      const res = await ctx.api.post("/courses", { title: "No seats?", capacity: 0 });
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/capacity/i);
    });

    it("rejects a non-integer capacity with 400", async () => {
      const res = await ctx.api.post("/courses", { title: "Half seat", capacity: 2.5 });
      expect(res.status).to.equal(400);
    });
  });

  describe("GET /courses", () => {
    it("returns an empty array when the store is empty", async () => {
      const res = await ctx.api.get("/courses");
      expect(res.status).to.equal(200);
      expect(res.data).to.deep.equal([]);
    });

    it("returns all created courses", async () => {
      await ctx.api.post("/courses", { title: "Course A", capacity: 10 });
      await ctx.api.post("/courses", { title: "Course B", capacity: 10 });
      const res = await ctx.api.get("/courses");
      expect(res.status).to.equal(200);
      expect(res.data).to.have.length(2);
      expect(res.data.map((c: { title: string }) => c.title)).to.have.members(["Course A", "Course B"]);
    });

    it("rejects an invalid status filter with 400", async () => {
      const res = await ctx.api.get("/courses?status=archived");
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/status/i);
    });
  });
});
