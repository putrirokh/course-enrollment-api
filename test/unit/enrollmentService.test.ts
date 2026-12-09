// UNIT tests for the enrollment service - the business rules.
//
// No HTTP, no server: we reset the store, arrange data directly
// through store functions, then call enroll() and assert on what it
// returns or throws. If these pass but the integration tests fail,
// the bug is in the HTTP layer, not in the rules.

import { expect } from "chai";

import {
  countActiveEnrollments,
  createCourse,
  createStudent,
  resetStore,
  updateCourse,
} from "../../src/data/store";
import { HttpError } from "../../src/errors";
import { cancel, enroll } from "../../src/services/enrollmentService";

/** Asserts fn() throws exactly an HttpError with this status + message. */
function expectEnrollmentError(
  fn: () => unknown,
  status: number,
  messageMatch: RegExp,
): void {
  let thrown: unknown;
  try {
    fn();
  } catch (err) {
    thrown = err;
  }
  expect(thrown, "expected enroll() to throw").to.be.instanceOf(HttpError);
  expect((thrown as HttpError).status, "status code").to.equal(status);
  expect((thrown as HttpError).message, "message").to.match(messageMatch);
}

describe("enrollment service (unit)", () => {
  beforeEach(() => {
    resetStore();
  });

  /** Helper: creates a course and publishes it, ready for enrollments. */
  function publishedCourse(capacity = 10) {
    const course = createCourse({
      title: "Test course",
      description: "",
      capacity,
    });
    updateCourse(course.id, { status: "published" });
    return course;
  }

  it("creates an active enrollment for a published course", () => {
    const course = publishedCourse();
    const student = createStudent({ name: "Aditi", email: "aditi@example.com" });

    const enrollment = enroll(student.id, course.id);

    expect(enrollment.status).to.equal("active");
    expect(enrollment.studentId).to.equal(student.id);
    expect(enrollment.courseId).to.equal(course.id);
    expect(enrollment.cancelledAt).to.equal(null);
    expect(enrollment.createdAt).to.match(/^\d{4}-\d{2}-\d{2}T/);
    expect(countActiveEnrollments(course.id)).to.equal(1);
  });

  it("throws 404 for an unknown student", () => {
    const course = publishedCourse();
    expectEnrollmentError(
      () => enroll("no-such-student", course.id),
      404,
      /student .* not found/,
    );
  });

  it("throws 404 for an unknown course", () => {
    const student = createStudent({ name: "Ben", email: "ben@example.com" });
    expectEnrollmentError(
      () => enroll(student.id, "no-such-course"),
      404,
      /course .* not found/,
    );
  });

  it("rejects enrollment in a draft course (rule 2)", () => {
    // NOT published on purpose.
    const course = createCourse({ title: "Draft", description: "", capacity: 10 });
    const student = createStudent({ name: "Aditi", email: "aditi@example.com" });
    expectEnrollmentError(
      () => enroll(student.id, course.id),
      409,
      /not open for enrollment/,
    );
  });

  it("rejects a second ACTIVE enrollment (rule 3)", () => {
    const course = publishedCourse();
    const student = createStudent({ name: "Aditi", email: "aditi@example.com" });
    enroll(student.id, course.id); // first one succeeds
    expectEnrollmentError(
      () => enroll(student.id, course.id),
      409,
      /already has an active enrollment/,
    );
  });

  it("rejects enrollment at full capacity (rule 4)", () => {
    const course = publishedCourse(1); // exactly one seat
    const first = createStudent({ name: "Aditi", email: "aditi@example.com" });
    const second = createStudent({ name: "Ben", email: "ben@example.com" });
    enroll(first.id, course.id);
    expect(countActiveEnrollments(course.id)).to.equal(1);
    expectEnrollmentError(
      () => enroll(second.id, course.id),
      409,
      /full capacity/,
    );
  });

  describe("cancel", () => {
    it("cancels an active enrollment and stamps cancelledAt", () => {
      const course = publishedCourse();
      const student = createStudent({ name: "Aditi", email: "aditi@example.com" });
      const enrollment = enroll(student.id, course.id);

      const cancelled = cancel(enrollment.id);

      expect(cancelled.status).to.equal("cancelled");
      expect(cancelled.cancelledAt).to.match(/^\d{4}-\d{2}-\d{2}T/);
      // Rule 5: the seat is free again.
      expect(countActiveEnrollments(course.id)).to.equal(0);
    });

    it("throws 404 for an unknown enrollment", () => {
      expectEnrollmentError(
        () => cancel("no-such-enrollment"),
        404,
        /enrollment .* not found/,
      );
    });

    it("throws 409 when cancelling an already-cancelled enrollment", () => {
      const course = publishedCourse();
      const student = createStudent({ name: "Aditi", email: "aditi@example.com" });
      const enrollment = enroll(student.id, course.id);
      cancel(enrollment.id);

      expectEnrollmentError(
        () => cancel(enrollment.id),
        409,
        /already cancelled/,
      );
    });

    it("frees the seat: after cancelling, another student can enroll", () => {
      const course = publishedCourse(1); // one seat
      const first = createStudent({ name: "Aditi", email: "aditi@example.com" });
      const second = createStudent({ name: "Ben", email: "ben@example.com" });

      const firstEnrollment = enroll(first.id, course.id);
      expectEnrollmentError(
        () => enroll(second.id, course.id),
        409,
        /full capacity/,
      );

      cancel(firstEnrollment.id); // seat freed

      const secondEnrollment = enroll(second.id, course.id);
      expect(secondEnrollment.status).to.equal("active");
      expect(countActiveEnrollments(course.id)).to.equal(1);
    });
  });
});
