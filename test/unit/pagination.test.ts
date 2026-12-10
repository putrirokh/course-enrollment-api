// Unit tests for pagination plumbing: the query parser and the
// store's page slicing. No HTTP here - Task 10 wires the routes.

import { expect } from "chai";

import {
  createCourse,
  createEnrollment,
  createStudent,
  listCourses,
  listEnrollments,
  listStudents,
  resetStore,
  updateCourse,
} from "../../src/data/store";
import { HttpError } from "../../src/errors";
import {
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  parsePagination,
} from "../../src/utils/pagination";

/** Runs fn, expecting HttpError(400); returns it for message checks. */
function badRequest(fn: () => unknown): HttpError {
  try {
    fn();
  } catch (error) {
    if (error instanceof HttpError && error.status === 400) {
      return error;
    }
    throw error; // wrong kind of failure - let it fail the test loudly
  }
  throw new Error("expected a 400 HttpError but nothing was thrown");
}

describe("parsePagination", () => {
  it("falls back to the defaults when nothing is given", () => {
    expect(parsePagination({})).to.deep.equal({
      limit: DEFAULT_PAGE_LIMIT,
      offset: 0,
    });
  });

  it("treats empty strings as unset (the '?limit=' request)", () => {
    expect(parsePagination({ limit: "", offset: "" })).to.deep.equal({
      limit: DEFAULT_PAGE_LIMIT,
      offset: 0,
    });
  });

  it("accepts valid limit and offset as strings", () => {
    expect(parsePagination({ limit: "5", offset: "10" })).to.deep.equal({
      limit: 5,
      offset: 10,
    });
  });

  it("accepts offset 0 explicitly", () => {
    expect(parsePagination({ offset: "0" })).to.deep.equal({
      limit: DEFAULT_PAGE_LIMIT,
      offset: 0,
    });
  });

  it("accepts the cap itself: limit = 100", () => {
    expect(parsePagination({ limit: String(MAX_PAGE_LIMIT) })).to.deep.equal({
      limit: MAX_PAGE_LIMIT,
      offset: 0,
    });
  });

  it("rejects limit above the cap with 400", () => {
    const error = badRequest(() => parsePagination({ limit: "101" }));
    expect(error.message).to.match(/at most/);
  });

  it("rejects limit 0 with 400", () => {
    const error = badRequest(() => parsePagination({ limit: "0" }));
    expect(error.message).to.match(/at least 1/);
  });

  it("rejects a negative limit with 400", () => {
    badRequest(() => parsePagination({ limit: "-5" }));
  });

  it("rejects a negative offset with 400", () => {
    badRequest(() => parsePagination({ offset: "-1" }));
  });

  it("rejects a non-numeric limit with 400", () => {
    badRequest(() => parsePagination({ limit: "abc" }));
  });

  it("rejects a decimal limit with 400", () => {
    badRequest(() => parsePagination({ limit: "2.5" }));
  });

  it("rejects a repeated param (array value) with 400", () => {
    badRequest(() => parsePagination({ limit: ["1", "2"] }));
  });

  it("rejects an absurdly large offset with 400", () => {
    badRequest(() => parsePagination({ offset: "99999999999999999999" }));
  });
});

describe("store pagination", () => {
  beforeEach(() => {
    resetStore();
  });

  /** Five courses A..E, in creation order. */
  function fiveCourses(): void {
    for (const title of ["A", "B", "C", "D", "E"]) {
      createCourse({ title, description: "", capacity: 10 });
    }
  }

  it("slices: limit 2 offset 2 of five gives items 3-4 and total 5", () => {
    fiveCourses();
    const page = listCourses(undefined, { limit: 2, offset: 2 });
    expect(page.total).to.equal(5);
    expect(page.data.map((course) => course.title)).to.deep.equal(["C", "D"]);
  });

  it("offset past the end: empty data, correct total (a valid page)", () => {
    fiveCourses();
    const page = listCourses(undefined, { limit: 2, offset: 50 });
    expect(page.total).to.equal(5);
    expect(page.data).to.deep.equal([]);
  });

  it("combines the status filter with pagination", () => {
    fiveCourses();
    // Publish B, C, D: three matches. Page 1 of size 2 = B, C.
    for (const course of listCourses()) {
      if (["B", "C", "D"].includes(course.title)) {
        updateCourse(course.id, { status: "published" });
      }
    }
    const page = listCourses("published", { limit: 2, offset: 0 });
    expect(page.total).to.equal(3);
    expect(page.data.map((course) => course.title)).to.deep.equal(["B", "C"]);
  });

  it("still returns every row as a plain array without a page (route compat)", () => {
    fiveCourses();
    const all = listCourses();
    expect(all).to.have.length(5);
    expect(all[0].title).to.equal("A");
  });

  it("pages students", () => {
    for (const name of ["S1", "S2", "S3"]) {
      createStudent({ name, email: `${name.toLowerCase()}@example.com` });
    }
    const page = listStudents({ limit: 2, offset: 1 });
    expect(page.total).to.equal(3);
    expect(page.data.map((student) => student.name)).to.deep.equal(["S2", "S3"]);
  });

  it("pages enrollments with a filter combined", () => {
    const courseA = createCourse({ title: "A", description: "", capacity: 10 });
    const courseB = createCourse({ title: "B", description: "", capacity: 10 });
    const enroll = (courseId: string, email: string) => {
      const student = createStudent({ name: "S", email });
      return createEnrollment({ studentId: student.id, courseId });
    };
    enroll(courseA.id, "a1@example.com");
    enroll(courseA.id, "a2@example.com");
    enroll(courseA.id, "a3@example.com");
    enroll(courseB.id, "b1@example.com");

    const page = listEnrollments({ courseId: courseA.id }, { limit: 2, offset: 1 });
    // total counts only course A's enrollments - the filter applies
    // to the COUNT, not just the slice.
    expect(page.total).to.equal(3);
    expect(page.data).to.have.length(2);
    expect(page.data.every((e) => e.courseId === courseA.id)).to.be.true;
  });
});
