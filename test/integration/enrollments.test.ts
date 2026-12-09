// Integration tests for /enrollments - real app, real HTTP.
//
// Every business rule is tested over the public API: if these pass,
// an actual client enrolling an actual student hits exactly these
// status codes.

import { expect } from "chai";

import {
  resetStore,
  startTestServer,
  stopTestServer,
  type TestContext,
} from "../helpers";

describe("enrollments endpoints", () => {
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

  /** Creates a course via HTTP and publishes it. */
  async function createPublishedCourse(capacity = 10) {
    const created = (
      await ctx.api.post("/courses", { title: "Course", capacity })
    ).data;
    await ctx.api.patch(`/courses/${created.id}`, { status: "published" });
    return created;
  }

  /** Creates a student via HTTP. */
  async function createStudent(name: string, email: string) {
    return (await ctx.api.post("/students", { name, email })).data;
  }

  describe("POST /enrollments", () => {
    it("enrolls a student in a published course: 201, active", async () => {
      const course = await createPublishedCourse();
      const student = await createStudent("Aditi", "aditi@example.com");

      const res = await ctx.api.post("/enrollments", {
        studentId: student.id,
        courseId: course.id,
      });

      expect(res.status).to.equal(201);
      expect(res.data).to.include({
        studentId: student.id,
        courseId: course.id,
        status: "active",
      });
      expect(res.data.cancelledAt).to.equal(null);
    });

    it("rejects a missing studentId with 400", async () => {
      const course = await createPublishedCourse();
      const res = await ctx.api.post("/enrollments", { courseId: course.id });
      expect(res.status).to.equal(400);
    });

    it("rejects a missing courseId with 400", async () => {
      const student = await createStudent("Aditi", "aditi@example.com");
      const res = await ctx.api.post("/enrollments", { studentId: student.id });
      expect(res.status).to.equal(400);
    });

    it("returns 404 for an unknown student", async () => {
      const course = await createPublishedCourse();
      const res = await ctx.api.post("/enrollments", {
        studentId: "no-such-student",
        courseId: course.id,
      });
      expect(res.status).to.equal(404);
      expect(res.data.error).to.match(/student .* not found/);
    });

    it("returns 404 for an unknown course", async () => {
      const student = await createStudent("Aditi", "aditi@example.com");
      const res = await ctx.api.post("/enrollments", {
        studentId: student.id,
        courseId: "no-such-course",
      });
      expect(res.status).to.equal(404);
      expect(res.data.error).to.match(/course .* not found/);
    });

    it("rejects enrollment in a draft course (rule 2)", async () => {
      const created = (
        await ctx.api.post("/courses", { title: "Still draft", capacity: 10 })
      ).data; // never published
      const student = await createStudent("Aditi", "aditi@example.com");

      const res = await ctx.api.post("/enrollments", {
        studentId: student.id,
        courseId: created.id,
      });
      expect(res.status).to.equal(409);
      expect(res.data.error).to.match(/not open for enrollment/);
    });

    it("rejects a second active enrollment (rule 3)", async () => {
      const course = await createPublishedCourse();
      const student = await createStudent("Aditi", "aditi@example.com");
      await ctx.api.post("/enrollments", {
        studentId: student.id,
        courseId: course.id,
      });

      const res = await ctx.api.post("/enrollments", {
        studentId: student.id,
        courseId: course.id,
      });
      expect(res.status).to.equal(409);
      expect(res.data.error).to.match(/already has an active enrollment/);
    });

    it("rejects enrollment at full capacity (rule 4)", async () => {
      const course = await createPublishedCourse(1); // one seat
      const first = await createStudent("Aditi", "aditi@example.com");
      const second = await createStudent("Ben", "ben@example.com");
      await ctx.api.post("/enrollments", {
        studentId: first.id,
        courseId: course.id,
      });

      const res = await ctx.api.post("/enrollments", {
        studentId: second.id,
        courseId: course.id,
      });
      expect(res.status).to.equal(409);
      expect(res.data.error).to.match(/full capacity/);
    });
  });
});
