// Endpoint tests for /auth.
//
// INTEGRATION tests: real app, real HTTP via axios. Each test follows
// Arrange-Act-Assert, with the store reset before every test.

import { expect } from "chai";

import { resetStore, startTestServer, stopTestServer } from "../helpers";
import type { TestContext } from "../helpers";
import { ensureAdminUser } from "../../src/services/authService";

describe("auth endpoints", () => {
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

  const validRegistration = {
    name: "Auth User",
    email: "auth@example.com",
    password: "super-secret-9",
  };

  describe("POST /auth/register", () => {
    it("creates a user: 201, token, public user (trimmed + lowercased)", async () => {
      const res = await ctx.api.post("/auth/register", {
        name: "  Auth User  ",
        email: "Auth@Example.COM",
        password: "super-secret-9",
      });
      expect(res.status).to.equal(201);
      expect(res.data.token).to.match(/^[\da-f]{64}$/);
      expect(res.data.user.name).to.equal("Auth User");
      expect(res.data.user.email).to.equal("auth@example.com");
      expect(res.data.user.role).to.equal("student");
      // The hash must never reach a client.
      expect(res.data.user).to.not.have.property("passwordHash");
    });

    it("rejects a duplicate email with 409", async () => {
      await ctx.api.post("/auth/register", validRegistration);
      const res = await ctx.api.post("/auth/register", validRegistration);
      expect(res.status).to.equal(409);
    });

    it("rejects a short password with 400", async () => {
      const res = await ctx.api.post("/auth/register", {
        ...validRegistration,
        password: "short",
      });
      expect(res.status).to.equal(400);
    });

    it("rejects a missing password with 400", async () => {
      const { password: _omit, ...withoutPassword } = validRegistration;
      const res = await ctx.api.post("/auth/register", withoutPassword);
      expect(res.status).to.equal(400);
    });

    it("rejects an invalid email with 400", async () => {
      const res = await ctx.api.post("/auth/register", {
        ...validRegistration,
        email: "not-an-email",
      });
      expect(res.status).to.equal(400);
    });
  });

  describe("POST /auth/login", () => {
    it("logs in with correct credentials: 200 and a fresh token", async () => {
      const registered = await ctx.api.post(
        "/auth/register",
        validRegistration,
      );
      const res = await ctx.api.post("/auth/login", {
        email: validRegistration.email,
        password: validRegistration.password,
      });
      expect(res.status).to.equal(200);
      expect(res.data.user.id).to.equal(registered.data.user.id);
      // A new session means a new token - not the registration one.
      expect(res.data.token).to.not.equal(registered.data.token);
      expect(res.data.user).to.not.have.property("passwordHash");
    });

    it("rejects a wrong password with 401", async () => {
      await ctx.api.post("/auth/register", validRegistration);
      const res = await ctx.api.post("/auth/login", {
        email: validRegistration.email,
        password: "totally-wrong-pass",
      });
      expect(res.status).to.equal(401);
    });

    it("answers unknown email EXACTLY like a wrong password", async () => {
      await ctx.api.post("/auth/register", validRegistration);
      const unknownEmail = await ctx.api.post("/auth/login", {
        email: "nobody@example.com",
        password: validRegistration.password,
      });
      const wrongPassword = await ctx.api.post("/auth/login", {
        email: validRegistration.email,
        password: "totally-wrong-pass",
      });
      // Same status AND same body: no hint about which emails exist.
      expect(unknownEmail.status).to.equal(401);
      expect(wrongPassword.status).to.equal(401);
      expect(unknownEmail.data).to.deep.equal(wrongPassword.data);
    });

    it("rejects a missing password with 400", async () => {
      const res = await ctx.api.post("/auth/login", {
        email: validRegistration.email,
      });
      expect(res.status).to.equal(400);
    });
  });

  describe("GET /auth/me", () => {
    it("rejects a missing token with 401", async () => {
      const res = await ctx.api.get("/auth/me");
      expect(res.status).to.equal(401);
    });

    it("rejects a garbage token with 401", async () => {
      const res = await ctx.api.get("/auth/me", {
        headers: { Authorization: "Bearer not-a-real-token" },
      });
      expect(res.status).to.equal(401);
    });

    it("resolves a valid token to the user, without the hash", async () => {
      const registered = await ctx.api.post(
        "/auth/register",
        validRegistration,
      );
      const res = await ctx.api.get("/auth/me", {
        headers: { Authorization: `Bearer ${registered.data.token}` },
      });
      expect(res.status).to.equal(200);
      expect(res.data.id).to.equal(registered.data.user.id);
      expect(res.data.email).to.equal("auth@example.com");
      expect(res.data).to.not.have.property("passwordHash");
    });
  });

  describe("seeded admin", () => {
    it("logs in with the admin role", async () => {
      // Same call the real seed script makes at server startup.
      ensureAdminUser("admin@example.com", "admin-password-1");
      const res = await ctx.api.post("/auth/login", {
        email: "admin@example.com",
        password: "admin-password-1",
      });
      expect(res.status).to.equal(200);
      expect(res.data.user.role).to.equal("admin");
    });
  });
});
