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
import { ensureAdminUser } from "../services/authService";

export function seed(): void {
  seedAdmin();
  seedDevData();
}

/**
 * The admin account (created only if that email has no user yet).
 * Credentials come from env vars with dev-friendly defaults - set
 * ADMIN_EMAIL / ADMIN_PASSWORD in production, never rely on the
 * defaults there.
 */
function seedAdmin(): void {
  const email = (process.env.ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "admin123456";
  const created = ensureAdminUser(email, password);
  console.log(
    created
      ? `Seeded admin user ${email}`
      : `Admin user ${email} already exists - skipping.`,
  );
}

function seedDevData(): void {
  // Seed only when the database is EMPTY. v1 could re-seed on every
  // startup because its arrays were always empty after a restart.
  // Now that data lives in SQLite and survives restarts, seeding
  // unconditionally would insert a duplicate copy on every start -
  // so existing data always wins. (limit 1 = "just tell me IF
  // anything exists"; the total is what matters here.)
  const hasCourses = listCourses(undefined, { limit: 1, offset: 0 }).total > 0;
  const hasStudents = listStudents({ limit: 1, offset: 0 }).total > 0;
  if (hasCourses || hasStudents) {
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
    `Seeded ${listCourses(undefined, { limit: 1, offset: 0 }).total} courses and ${listStudents({ limit: 1, offset: 0 }).total} students`,
  );
}
