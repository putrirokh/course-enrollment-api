// Task 2.1 - shared configuration for every k6 script in this folder.
//
// Before this module, every smoke script hardcoded the same two facts:
// where the API lives, and which account to log in as. Configuration
// belongs in ONE place - the same instinct as the API's own
// process.env usage (src/server.ts reads PORT, DB_PATH, ADMIN_EMAIL...).
//
// __ENV is k6's bridge to environment variables: __ENV.BASE_URL holds
// whatever the environment gave the k6 process. Override per run with
// the -e flag:
//
//   k6 run -e BASE_URL=http://localhost:3000 perf/smoke/reads.js
//
// or set real environment variables first (PowerShell:
//   $env:BASE_URL = "https://api.example.com"
// ) - __ENV sees both. Missing values fall back to the local dev
// defaults, so a plain "k6 run perf/smoke/health.js" just works.

// A trailing slash would turn http://host:3000 into
// http://host:3000//health - harmless-looking, wrong route. Strip them.
//
// NOTE: we use the older "||" instead of the newer "??" on purpose.
// k6's JavaScript compiler (v0.50 here) does not parse the newest
// syntax - the first run of this file failed with a SyntaxError on
// "??" (exit code 107). k6 is not Node: write conservative JavaScript.
export const BASE_URL = (__ENV.BASE_URL || "http://localhost:3000").replace(
  /\/+$/,
  "",
);

// The seeded admin account (dev defaults from src/data/seed.ts and the
// README). Override when an environment seeded different credentials.
export const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || "admin@example.com";
export const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || "admin123456";

// Print the target once per run, so a stray -e flag shows up in the
// output instead of silently pointing the whole suite at the wrong server.
console.log(`k6 target: ${BASE_URL}`);
