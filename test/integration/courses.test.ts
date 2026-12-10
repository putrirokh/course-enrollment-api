// Endpoint tests for /courses.
//
// These are INTEGRATION tests: real app, real HTTP via axios. Each
// test follows Arrange-Act-Assert:
//   1. Arrange - reset the store (beforeEach) and create fixtures
//   2. Act     - make ONE request
//   3. Assert  - status code AND response body
//
// Since rule 8, course WRITES need an admin: every test gets a fresh
// `admin` axios client (bearer token attached) via loginAsAdmin.
// Reads stay public and use the plain ctx.api client.

import type { AxiosInstance } from "axios";
import { expect } from "chai";

import {
  loginAsAdmin,
  registerStudent,
  resetStore,
  startTestServer,
  stopTestServer,
  type TestContext,
} from "../helpers";

describe("courses endpoints", () => {
  let ctx: TestContext;
  let admin: AxiosInstance;

  before(async () => {
    ctx = await startTestServer();
  });

  after(async () => {
    await stopTestServer(ctx);
  });

  beforeEach(async () => {
    resetStore();
    admin = await loginAsAdmin(ctx);
  });

  describe("POST /courses", () => {
    it("creates a course: 201, draft status, server-assigned id", async () => {
      const res = await admin.post("/courses", {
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
      const res = await admin.post("/courses", { title: "Only title", capacity: 5 });
      expect(res.status).to.equal(201);
      expect(res.data.description).to.equal("");
    });

    it("rejects a missing title with 400", async () => {
      const res = await admin.post("/courses", { capacity: 20 });
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/title/i);
    });

    it("rejects capacity 0 with 400", async () => {
      const res = await admin.post("/courses", { title: "No seats?", capacity: 0 });
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/capacity/i);
    });

    it("rejects a non-integer capacity with 400", async () => {
      const res = await admin.post("/courses", { title: "Half seat", capacity: 2.5 });
      expect(res.status).to.equal(400);
    });

    it("rejects a whitespace-only title with 400", async () => {
      const res = await admin.post("/courses", { title: "   ", capacity: 5 });
      expect(res.status).to.equal(400);
    });

    it("rejects a non-string title with 400", async () => {
      const res = await admin.post("/courses", { title: 123, capacity: 5 });
      expect(res.status).to.equal(400);
    });

    it("rejects a non-numeric capacity with 400", async () => {
      const res = await admin.post("/courses", { title: "T", capacity: "ten" });
      expect(res.status).to.equal(400);
    });

    it("rejects a missing request body with 400", async () => {
      const res = await admin.post("/courses");
      expect(res.status).to.equal(400);
    });

    it("answers 400 (not 500) for malformed JSON", async () => {
      const res = await admin.post("/courses", '{"title": broken', {
        headers: { "Content-Type": "application/json" },
      });
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/invalid request body/i);
    });

    it("silently ignores unknown extra fields", async () => {
      const res = await admin.post("/courses", {
        title: "Pinned behavior",
        capacity: 5,
        ownerId: "should-not-exist",
      });
      expect(res.status).to.equal(201);
      expect(res.data).to.not.have.property("ownerId");
    });
  });

  describe("GET /courses", () => {
    it("returns an empty page when the store is empty", async () => {
      const res = await ctx.api.get("/courses");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.deep.equal([]);
      expect(res.data.pagination).to.deep.equal({ total: 0, limit: 20, offset: 0 });
    });

    it("returns created courses with the envelope", async () => {
      await admin.post("/courses", { title: "Course A", capacity: 10 });
      await admin.post("/courses", { title: "Course B", capacity: 10 });
      const res = await ctx.api.get("/courses");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(2);
      expect(res.data.pagination.total).to.equal(2);
      expect(res.data.data.map((c: { title: string }) => c.title)).to.have.members(["Course A", "Course B"]);
    });

    it("rejects an invalid status filter with 400", async () => {
      const res = await ctx.api.get("/courses?status=archived");
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/status/i);
    });
  });

  describe("GET /courses/:id", () => {
    it("returns the requested course with 200", async () => {
      const created = (
        await admin.post("/courses", { title: "Findable", capacity: 5 })
      ).data;
      const res = await ctx.api.get(`/courses/${created.id}`);
      expect(res.status).to.equal(200);
      expect(res.data.id).to.equal(created.id);
      expect(res.data.title).to.equal("Findable");
    });

    it("returns 404 for an unknown id", async () => {
      const res = await ctx.api.get("/courses/does-not-exist");
      expect(res.status).to.equal(404);
      expect(res.data.error).to.include("not found");
    });
  });

  describe("PATCH /courses/:id", () => {
    it("updates the title and returns 200", async () => {
      const created = (
        await admin.post("/courses", { title: "Old title", capacity: 5 })
      ).data;
      const res = await admin.patch(`/courses/${created.id}`, {
        title: "New title",
      });
      expect(res.status).to.equal(200);
      expect(res.data.title).to.equal("New title");
      expect(res.data.capacity).to.equal(5); // untouched fields stay
    });

    it("publishes a course via status update", async () => {
      const created = (
        await admin.post("/courses", { title: "To publish", capacity: 5 })
      ).data;
      const res = await admin.patch(`/courses/${created.id}`, {
        status: "published",
      });
      expect(res.status).to.equal(200);
      expect(res.data.status).to.equal("published");
    });

    it("rejects an invalid status with 400", async () => {
      const created = (
        await admin.post("/courses", { title: "T", capacity: 5 })
      ).data;
      const res = await admin.patch(`/courses/${created.id}`, {
        status: "archived",
      });
      expect(res.status).to.equal(400);
    });

    it("rejects an empty update with 400", async () => {
      const created = (
        await admin.post("/courses", { title: "T", capacity: 5 })
      ).data;
      const res = await admin.patch(`/courses/${created.id}`, {});
      expect(res.status).to.equal(400);
    });

    it("returns 404 for an unknown id (as admin - auth passes first)", async () => {
      const res = await admin.patch("/courses/nope", { title: "X" });
      expect(res.status).to.equal(404);
    });

    it("updates the description with 200", async () => {
      const created = (
        await admin.post("/courses", { title: "T", capacity: 5 })
      ).data;
      const res = await admin.patch(`/courses/${created.id}`, {
        description: "Fresh description",
      });
      expect(res.status).to.equal(200);
      expect(res.data.description).to.equal("Fresh description");
    });

    it("updates several fields at once with 200", async () => {
      const created = (
        await admin.post("/courses", { title: "T", capacity: 5 })
      ).data;
      const res = await admin.patch(`/courses/${created.id}`, {
        title: "Renamed",
        capacity: 12,
        status: "published",
      });
      expect(res.status).to.equal(200);
      expect(res.data.title).to.equal("Renamed");
      expect(res.data.capacity).to.equal(12);
      expect(res.data.status).to.equal("published");
    });

    // Rule 7 needs TWO active enrollments to test over HTTP: a 409
    // requires a VALID capacity request (>= 1) that is still below
    // the active count - impossible with only one enrollment.
    async function courseWithTwoEnrollments(title: string) {
      const created = (
        await admin.post("/courses", { title, capacity: 5 })
      ).data;
      await admin.patch(`/courses/${created.id}`, { status: "published" });
      const s1 = (
        await ctx.api.post("/students", {
          name: "Student One",
          email: "rule7-a@example.com",
        })
      ).data;
      const s2 = (
        await ctx.api.post("/students", {
          name: "Student Two",
          email: "rule7-b@example.com",
        })
      ).data;
      await ctx.api.post("/enrollments", {
        studentId: s1.id,
        courseId: created.id,
      });
      await ctx.api.post("/enrollments", {
        studentId: s2.id,
        courseId: created.id,
      });
      return created;
    }

    it("blocks lowering capacity below active enrollments (rule 7)", async () => {
      const created = await courseWithTwoEnrollments("Rule 7 course");
      const res = await admin.patch(`/courses/${created.id}`, {
        capacity: 1,
      });
      expect(res.status).to.equal(409);
      expect(res.data.error).to.match(/2 active enrollment/);

      // Nothing was applied: the stored capacity is still 5.
      const check = await ctx.api.get(`/courses/${created.id}`);
      expect(check.data.capacity).to.equal(5);
    });

    it("allows lowering capacity to exactly the active count (rule 7)", async () => {
      const created = await courseWithTwoEnrollments("Rule 7 edge");
      const res = await admin.patch(`/courses/${created.id}`, {
        capacity: 2,
      });
      expect(res.status).to.equal(200);
      expect(res.data.capacity).to.equal(2);
    });

    it("allows changing capacity on a course with no enrollments", async () => {
      const created = (
        await admin.post("/courses", { title: "Empty course", capacity: 3 })
      ).data;
      const res = await admin.patch(`/courses/${created.id}`, {
        capacity: 10,
      });
      expect(res.status).to.equal(200);
      expect(res.data.capacity).to.equal(10);
    });
  });

  describe("GET /courses?status=", () => {
    it("filters by published status", async () => {
      await admin.post("/courses", { title: "Draft course", capacity: 5 });
      const pub = (
        await admin.post("/courses", { title: "Published course", capacity: 5 })
      ).data;
      await admin.patch(`/courses/${pub.id}`, { status: "published" });

      const res = await ctx.api.get("/courses?status=published");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(1);
      expect(res.data.data[0].title).to.equal("Published course");
      expect(res.data.pagination.total).to.equal(1);
    });
  });

  describe("GET /courses pagination", () => {
    /** Three courses P1..P3, in creation order. */
    async function threeCourses() {
      for (const title of ["P1", "P2", "P3"]) {
        await admin.post("/courses", { title, capacity: 5 });
      }
    }

    it("returns the envelope with default pagination", async () => {
      await threeCourses();
      const res = await ctx.api.get("/courses");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(3);
      expect(res.data.pagination).to.deep.equal({ total: 3, limit: 20, offset: 0 });
    });

    it("slices with custom limit and offset", async () => {
      await threeCourses();
      const res = await ctx.api.get("/courses?limit=2&offset=1");
      expect(res.status).to.equal(200);
      expect(res.data.data.map((c: { title: string }) => c.title)).to.deep.equal(["P2", "P3"]);
      expect(res.data.pagination).to.deep.equal({ total: 3, limit: 2, offset: 1 });
    });

    it("reports the total even when the page is shorter", async () => {
      await threeCourses();
      const res = await ctx.api.get("/courses?limit=2&offset=0");
      expect(res.data.data).to.have.length(2);
      expect(res.data.pagination.total).to.equal(3);
    });

    it("answers an out-of-range offset with an empty page, not an error", async () => {
      await threeCourses();
      const res = await ctx.api.get("/courses?offset=50");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.deep.equal([]);
      expect(res.data.pagination.total).to.equal(3);
    });

    it("rejects a bad limit with 400", async () => {
      const res = await ctx.api.get("/courses?limit=abc");
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/limit/i);
    });

    it("rejects a bad offset with 400", async () => {
      const res = await ctx.api.get("/courses?offset=-1");
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/offset/i);
    });
  });

  describe("DELETE /courses/:id", () => {
    it("deletes an empty course and returns 204", async () => {
      const created = (
        await admin.post("/courses", { title: "Deletable", capacity: 5 })
      ).data;
      const res = await admin.delete(`/courses/${created.id}`);
      expect(res.status).to.equal(204);
      expect(res.data).to.equal(""); // no body on 204

      const check = await ctx.api.get(`/courses/${created.id}`);
      expect(check.status).to.equal(404); // really gone
    });

    it("returns 404 for an unknown id (as admin - auth passes first)", async () => {
      const res = await admin.delete("/courses/nope");
      expect(res.status).to.equal(404);
    });

    it("blocks deleting a course with active enrollments (rule 6)", async () => {
      const created = (
        await admin.post("/courses", { title: "Has students", capacity: 5 })
      ).data;
      // Arrange through the real API: publish the course, create a
      // student, enroll for real. (An early v1 draft of this test
      // inserted a fake enrollment directly into the store; the
      // database's foreign keys now - correctly - forbid enrollments
      // for students that do not exist.)
      await admin.patch(`/courses/${created.id}`, { status: "published" });
      const student = (
        await ctx.api.post("/students", {
          name: "Enrolled Student",
          email: "enrolled@example.com",
        })
      ).data;
      await ctx.api.post("/enrollments", {
        studentId: student.id,
        courseId: created.id,
      });

      const res = await admin.delete(`/courses/${created.id}`);
      expect(res.status).to.equal(409);
      expect(res.data.error).to.match(/active enrollment/i);

      // The course must still exist.
      const check = await ctx.api.get(`/courses/${created.id}`);
      expect(check.status).to.equal(200);
    });
  });

  describe("authentication (rule 8)", () => {
    it("rejects course creation with no token: 401 (unauthenticated)", async () => {
      const res = await ctx.api.post("/courses", {
        title: "No token",
        capacity: 5,
      });
      expect(res.status).to.equal(401);
      expect(res.data.error).to.match(/token/i);
    });

    it("rejects course creation with a STUDENT token: 403 (not allowed)", async () => {
      const student = await registerStudent(ctx);
      const res = await student.post("/courses", {
        title: "Student attempt",
        capacity: 5,
      });
      expect(res.status).to.equal(403);
      expect(res.data.error).to.match(/admin/i);
    });

    it("rejects updates with a student token: 403", async () => {
      const created = (
        await admin.post("/courses", { title: "Guarded", capacity: 5 })
      ).data;
      const student = await registerStudent(ctx);
      const res = await student.patch(`/courses/${created.id}`, {
        title: "Hijack",
      });
      expect(res.status).to.equal(403);
    });

    it("rejects deletes with a student token: 403", async () => {
      const created = (
        await admin.post("/courses", { title: "Guarded", capacity: 5 })
      ).data;
      const student = await registerStudent(ctx);
      const res = await student.delete(`/courses/${created.id}`);
      expect(res.status).to.equal(403);
    });

    it("keeps the catalog public: GET /courses needs no token", async () => {
      await admin.post("/courses", { title: "Public sight", capacity: 5 });
      const res = await ctx.api.get("/courses");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(1);
      expect(res.data.pagination.total).to.equal(1);
    });

    it("keeps single-course reads public with no token", async () => {
      const created = (
        await admin.post("/courses", { title: "Public detail", capacity: 5 })
      ).data;
      const res = await ctx.api.get(`/courses/${created.id}`);
      expect(res.status).to.equal(200);
      expect(res.data.title).to.equal("Public detail");
    });

    it("keeps course rosters public with no token", async () => {
      const created = (
        await admin.post("/courses", { title: "Public roster", capacity: 5 })
      ).data;
      const res = await ctx.api.get(`/courses/${created.id}/enrollments`);
      expect(res.status).to.equal(200);
      expect(res.data.data).to.deep.equal([]);
      expect(res.data.pagination.total).to.equal(0);
    });
  });

  describe("unknown routes", () => {
    it("answers JSON 404 for unmounted paths", async () => {
      const res = await ctx.api.get("/nope");
      expect(res.status).to.equal(404);
      expect(res.data).to.deep.equal({ error: "not found" });
    });

    it("answers JSON 404 for unsupported methods on known paths", async () => {
      const res = await ctx.api.put("/courses");
      expect(res.status).to.equal(404);
    });
  });

  describe("GET /courses/:id/enrollments", () => {
    it("lists the enrollments of a course", async () => {
      const course = (
        await admin.post("/courses", { title: "Roster target", capacity: 10 })
      ).data;
      await admin.patch(`/courses/${course.id}`, { status: "published" });
      const aditi = (
        await ctx.api.post("/students", { name: "Aditi", email: "aditi@example.com" })
      ).data;
      const ben = (
        await ctx.api.post("/students", { name: "Ben", email: "ben@example.com" })
      ).data;
      await ctx.api.post("/enrollments", { studentId: aditi.id, courseId: course.id });
      await ctx.api.post("/enrollments", { studentId: ben.id, courseId: course.id });

      const res = await ctx.api.get(`/courses/${course.id}/enrollments`);
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(2);
      expect(res.data.pagination.total).to.equal(2);
      expect(
        res.data.data.every((e: { courseId: string }) => e.courseId === course.id),
      ).to.be.true;
    });

    it("returns an empty page for a course with no enrollments", async () => {
      const course = (
        await admin.post("/courses", { title: "Lonely", capacity: 10 })
      ).data;
      const res = await ctx.api.get(`/courses/${course.id}/enrollments`);
      expect(res.status).to.equal(200);
      expect(res.data.data).to.deep.equal([]);
      expect(res.data.pagination.total).to.equal(0);
    });

    it("returns 404 for an unknown course", async () => {
      const res = await ctx.api.get("/courses/nope/enrollments");
      expect(res.status).to.equal(404);
    });
  });
});
