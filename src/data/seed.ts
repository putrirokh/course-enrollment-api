// Development seed data.
//
// Gives the running server something to work with so you do not have
// to create every record by hand while testing. In a production-style
// project this would be a separate, carefully controlled migration
// step - here it simply runs at server start.

import {
  createCourse,
  createStudent,
  listCourses,
  listStudents,
} from "./store";

export function seed(): void {
  // Seed only when the database is EMPTY. v1 could re-seed on every
  // startup because its arrays were always empty after a restart.
  // Now that courses live in SQLite and survive restarts, seeding
  // unconditionally would insert a duplicate copy on every start -
  // so existing data always wins.
  if (listCourses().length > 0 || listStudents().length > 0) {
    console.log("Database already has data - skipping seed.");
    return;
  }

  // Intro has plenty of seats; Advanced is deliberately small so
  // capacity rule (rule 4) is easy to hit during manual testing.
  createCourse({
    title: "Introduction to TypeScript",
    description: "Types, interfaces and strict mode for JavaScript developers.",
    capacity: 30,
  });

  createCourse({
    title: "Advanced Node.js Patterns",
    description: "Streams, event loop internals and performance tuning.",
    capacity: 2,
  });

  createStudent({ name: "Aditi Sharma", email: "aditi@example.com" });
  createStudent({ name: "Ben Carter", email: "ben@example.com" });

  console.log(
    `Seeded ${listCourses().length} courses and ${listStudents().length} students`,
  );
}
