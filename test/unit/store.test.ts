// Unit tests for the data layer itself.
//
// The integration tests exercise the HTTP surface, where the
// enrollment service rejects unknown ids with 404 BEFORE the store is
// ever reached - so a foreign-key violation is impossible to trigger
// from a real client. These tests call the store functions directly
// to prove the database's own safety net (the FOREIGN KEY constraints
// defined in db.ts) exists behind the service rules.

import { expect } from "chai";

import {
  createCourse,
  createEnrollment,
  createStudent,
  resetStore,
} from "../../src/data/store";

describe("store (data layer)", () => {
  beforeEach(() => {
    resetStore();
  });

  describe("createEnrollment foreign keys", () => {
    it("rejects an enrollment whose courseId does not exist", () => {
      expect(() =>
        createEnrollment({ studentId: "anyone", courseId: "no-such-course" }),
      ).to.throw();
    });

    it("rejects an enrollment whose studentId does not exist", () => {
      const course = createCourse({
        title: "FK course",
        description: "For the foreign-key test",
        capacity: 10,
      });
      expect(() =>
        createEnrollment({ studentId: "no-such-student", courseId: course.id }),
      ).to.throw();
    });

    it("accepts an enrollment whose student and course both exist", () => {
      const course = createCourse({
        title: "Happy path",
        description: "For the foreign-key test",
        capacity: 10,
      });
      const student = createStudent({
        name: "Real Student",
        email: "real@example.com",
      });
      const enrollment = createEnrollment({
        studentId: student.id,
        courseId: course.id,
      });
      expect(enrollment.status).to.equal("active");
      expect(enrollment.cancelledAt).to.equal(null);
    });
  });
});
