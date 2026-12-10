// Unit tests for the course service - the business rules around
// courses, tested directly with no HTTP and no server (the same
// approach as the enrollment service tests).

import { expect } from "chai";

import {
  cancelEnrollment,
  createCourse,
  createEnrollment,
  createStudent,
  findCourseById,
  resetStore,
} from "../../src/data/store";
import { HttpError } from "../../src/errors";
import { updateCourse } from "../../src/services/courseService";

describe("course service", () => {
  beforeEach(() => {
    resetStore();
  });

  let emailCounter = 0;

  /**
   * Fixture: a course with the given capacity, `active` active
   * enrollments and `cancelled` cancelled ones. Every enrollment gets
   * its own student - each email must be unique, because the students
   * table has a UNIQUE constraint on it.
   */
  function courseWithEnrollments(
    capacity: number,
    active: number,
    cancelled = 0,
  ) {
    const course = createCourse({
      title: "Rule 7 fixture",
      description: "",
      capacity,
    });
    const enrollOnce = () => {
      emailCounter += 1;
      const student = createStudent({
        name: "Student",
        email: `student-${emailCounter}@example.com`,
      });
      return createEnrollment({ studentId: student.id, courseId: course.id });
    };
    for (let i = 0; i < active; i += 1) {
      enrollOnce();
    }
    for (let i = 0; i < cancelled; i += 1) {
      cancelEnrollment(enrollOnce().id);
    }
    return course;
  }

  describe("rule 7: capacity cannot drop below active enrollments", () => {
    it("blocks lowering capacity below the active count with 409", () => {
      const course = courseWithEnrollments(5, 3);
      expect(() => updateCourse(course.id, { capacity: 2 }))
        .to.throw(HttpError)
        .with.property("status", 409);
    });

    it("names the active count in the error message", () => {
      const course = courseWithEnrollments(5, 3);
      expect(() => updateCourse(course.id, { capacity: 2 })).to.throw(
        HttpError,
        /3 active enrollment/,
      );
    });

    it("allows lowering capacity to exactly the active count", () => {
      const course = courseWithEnrollments(5, 3);
      const updated = updateCourse(course.id, { capacity: 3 });
      expect(updated.capacity).to.equal(3);
    });

    it("ignores cancelled enrollments when counting (rule 5)", () => {
      // 3 active + 2 cancelled: the cancelled seats are free, so
      // capacity 3 is legal.
      const course = courseWithEnrollments(6, 3, 2);
      const updated = updateCourse(course.id, { capacity: 3 });
      expect(updated.capacity).to.equal(3);
    });

    it("does not apply ANY of the update when the rule blocks it", () => {
      const course = courseWithEnrollments(5, 3);
      expect(() =>
        updateCourse(course.id, { title: "Renamed", capacity: 1 }),
      ).to.throw(HttpError);
      // The rename must NOT have been applied either - the rule runs
      // before anything is written.
      expect(findCourseById(course.id)?.title).to.equal("Rule 7 fixture");
    });

    it("leaves non-capacity updates alone", () => {
      const course = courseWithEnrollments(5, 3);
      const updated = updateCourse(course.id, { title: "Renamed" });
      expect(updated.title).to.equal("Renamed");
    });

    it("allows raising capacity freely", () => {
      const course = courseWithEnrollments(2, 1);
      const updated = updateCourse(course.id, { capacity: 100 });
      expect(updated.capacity).to.equal(100);
    });

    it("allows any valid capacity on a course with zero enrollments", () => {
      const course = courseWithEnrollments(1, 0);
      const updated = updateCourse(course.id, { capacity: 50 });
      expect(updated.capacity).to.equal(50);
    });

    it("returns 404 for an unknown course id", () => {
      expect(() => updateCourse("no-such-id", { title: "X" }))
        .to.throw(HttpError)
        .with.property("status", 404);
    });
  });
});
