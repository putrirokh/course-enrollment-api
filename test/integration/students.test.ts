// Integration tests for /students - real app, real HTTP via axios.

import { expect } from "chai";

import {
  resetStore,
  startTestServer,
  stopTestServer,
  type TestContext,
} from "../helpers";

describe("students endpoints", () => {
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

  describe("POST /students", () => {
    it("creates a student: 201, trimmed name, lowercased email", async () => {
      const res = await ctx.api.post("/students", {
        name: "  Aditi Sharma  ",
        email: "Aditi@Example.COM",
      });
      expect(res.status).to.equal(201);
      expect(res.data).to.include({
        name: "Aditi Sharma",
        email: "aditi@example.com",
      });
      expect(res.data.id).to.be.a("string").and.not.be.empty;
    });

    it("rejects a missing name with 400", async () => {
      const res = await ctx.api.post("/students", { email: "a@example.com" });
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/name/i);
    });

    it("rejects an invalid email with 400", async () => {
      const res = await ctx.api.post("/students", {
        name: "A",
        email: "not-an-email",
      });
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/email/i);
    });

    it("rejects a duplicate email with 409", async () => {
      await ctx.api.post("/students", { name: "A", email: "a@example.com" });
      const res = await ctx.api.post("/students", {
        name: "Impostor",
        email: "a@example.com",
      });
      expect(res.status).to.equal(409);
      expect(res.data.error).to.match(/already exists/i);
    });

    it("treats emails case-insensitively when checking duplicates", async () => {
      await ctx.api.post("/students", { name: "A", email: "a@example.com" });
      const res = await ctx.api.post("/students", {
        name: "B",
        email: "A@EXAMPLE.COM",
      });
      expect(res.status).to.equal(409);
    });
  });

  describe("GET /students", () => {
    it("returns an empty page when the store is empty", async () => {
      const res = await ctx.api.get("/students");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.deep.equal([]);
      expect(res.data.pagination).to.deep.equal({ total: 0, limit: 20, offset: 0 });
    });

    it("returns created students with the envelope", async () => {
      await ctx.api.post("/students", { name: "A", email: "a@example.com" });
      await ctx.api.post("/students", { name: "B", email: "b@example.com" });
      const res = await ctx.api.get("/students");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(2);
      expect(res.data.pagination.total).to.equal(2);
      expect(res.data.data.map((s: { name: string }) => s.name)).to.have.members([
        "A",
        "B",
      ]);
    });

    it("slices with custom limit and offset", async () => {
      await ctx.api.post("/students", { name: "S1", email: "s1@example.com" });
      await ctx.api.post("/students", { name: "S2", email: "s2@example.com" });
      await ctx.api.post("/students", { name: "S3", email: "s3@example.com" });
      const res = await ctx.api.get("/students?limit=2&offset=1");
      expect(res.status).to.equal(200);
      expect(res.data.data.map((s: { name: string }) => s.name)).to.deep.equal(["S2", "S3"]);
      expect(res.data.pagination).to.deep.equal({ total: 3, limit: 2, offset: 1 });
    });

    it("rejects a bad limit with 400", async () => {
      const res = await ctx.api.get("/students?limit=zero");
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/limit/i);
    });
  });
});
