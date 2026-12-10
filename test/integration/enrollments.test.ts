// Integration tests for /enrollments - real app, real HTTP.
//
// Every business rule is tested over the public API: if these pass,
// an actual client enrolling an actual student hits exactly these
// status codes.
//
// Enrolling and cancelling are open to everyone. Creating the COURSE
// the fixtures enroll into needs an admin (rule 8), so this file has
// an `admin` client for setup; the enrollment calls themselves use
// the plain ctx.api - that openness is deliberate and tested here.

import type { AxiosInstance } from "axios";
import { expect } from "chai";

import {
  loginAsAdmin,
  resetStore,
  startTestServer,
  stopTestServer,
  type TestContext,
} from "../helpers";

describe("enrollments endpoints", () => {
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

  /** Creates a course via HTTP and publishes it. */
  async function createPublishedCourse(capacity = 10) {
    const created = (
      await admin.post("/courses", { title: "Course", capacity })
    ).data;
    await admin.patch(`/courses/${created.id}`, { status: "published" });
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
        await admin.post("/courses", { title: "Still draft", capacity: 10 })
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

  describe("POST /enrollments/:id/cancel", () => {
    it("cancels an enrollment and returns it with 200", async () => {
      const course = await createPublishedCourse();
      const student = await createStudent("Aditi", "aditi@example.com");
      const enrollment = (
        await ctx.api.post("/enrollments", {
          studentId: student.id,
          courseId: course.id,
        })
      ).data;

      const res = await ctx.api.post(`/enrollments/${enrollment.id}/cancel`);
      expect(res.status).to.equal(200);
      expect(res.data.status).to.equal("cancelled");
      expect(res.data.cancelledAt).to.match(/^\d{4}-\d{2}-\d{2}T/);
    });

    it("returns 404 for an unknown enrollment", async () => {
      const res = await ctx.api.post("/enrollments/no-such-id/cancel");
      expect(res.status).to.equal(404);
    });

    it("rejects cancelling twice with 409", async () => {
      const course = await createPublishedCourse();
      const student = await createStudent("Aditi", "aditi@example.com");
      const enrollment = (
        await ctx.api.post("/enrollments", {
          studentId: student.id,
          courseId: course.id,
        })
      ).data;
      await ctx.api.post(`/enrollments/${enrollment.id}/cancel`);

      const res = await ctx.api.post(`/enrollments/${enrollment.id}/cancel`);
      expect(res.status).to.equal(409);
      expect(res.data.error).to.match(/already cancelled/);
    });

    it("frees the seat: cancel, then re-enroll succeeds (rule 5)", async () => {
      const course = await createPublishedCourse(1); // one seat
      const first = await createStudent("Aditi", "aditi@example.com");
      const second = await createStudent("Ben", "ben@example.com");
      const firstEnrollment = (
        await ctx.api.post("/enrollments", {
          studentId: first.id,
          courseId: course.id,
        })
      ).data;

      // Seat full: second student is rejected...
      const blocked = await ctx.api.post("/enrollments", {
        studentId: second.id,
        courseId: course.id,
      });
      expect(blocked.status).to.equal(409);

      // ...but after cancellation the seat is free again.
      await ctx.api.post(`/enrollments/${firstEnrollment.id}/cancel`);
      const reEnrolled = await ctx.api.post("/enrollments", {
        studentId: second.id,
        courseId: course.id,
      });
      expect(reEnrolled.status).to.equal(201);
      expect(reEnrolled.data.status).to.equal("active");
    });
  });

  describe("GET /enrollments", () => {
    /** Creates a published course + two students + two enrollments. */
    async function arrangeTwoEnrollments() {
      const course = await createPublishedCourse();
      const aditi = await createStudent("Aditi", "aditi@example.com");
      const ben = await createStudent("Ben", "ben@example.com");
      await ctx.api.post("/enrollments", {
        studentId: aditi.id,
        courseId: course.id,
      });
      await ctx.api.post("/enrollments", {
        studentId: ben.id,
        courseId: course.id,
      });
      return { course, aditi, ben };
    }

    it("lists all enrollments with no filter", async () => {
      await arrangeTwoEnrollments();
      const res = await ctx.api.get("/enrollments");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(2);
      expect(res.data.pagination.total).to.equal(2);
    });

    it("filters by studentId", async () => {
      const { aditi } = await arrangeTwoEnrollments();
      const res = await ctx.api.get(`/enrollments?studentId=${aditi.id}`);
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(1);
      expect(res.data.pagination.total).to.equal(1);
      expect(res.data.data[0].studentId).to.equal(aditi.id);
    });

    it("filters by courseId", async () => {
      const { course } = await arrangeTwoEnrollments();
      const res = await ctx.api.get(`/enrollments?courseId=${course.id}`);
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(2);
      expect(res.data.pagination.total).to.equal(2);
      expect(res.data.data.every((e: { courseId: string }) => e.courseId === course.id)).to.be.true;
    });

    it("combines both filters", async () => {
      const { course, ben } = await arrangeTwoEnrollments();
      const res = await ctx.api.get(
        `/enrollments?studentId=${ben.id}&courseId=${course.id}`,
      );
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(1);
    });

    it("slices with custom limit and offset", async () => {
      await arrangeTwoEnrollments();
      const res = await ctx.api.get("/enrollments?limit=1&offset=1");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.have.length(1);
      expect(res.data.pagination).to.deep.equal({ total: 2, limit: 1, offset: 1 });
    });

    it("rejects a bad limit with 400", async () => {
      const res = await ctx.api.get("/enrollments?limit=xyz");
      expect(res.status).to.equal(400);
      expect(res.data.error).to.match(/limit/i);
    });

    it("returns an empty page (not 404) for a filter matching nothing", async () => {
      await arrangeTwoEnrollments();
      const res = await ctx.api.get("/enrollments?studentId=nobody");
      expect(res.status).to.equal(200);
      expect(res.data.data).to.deep.equal([]);
      expect(res.data.pagination.total).to.equal(0);
    });
  });
});
