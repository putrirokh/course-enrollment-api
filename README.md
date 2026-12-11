# Course Enrollment API

[![CI](https://github.com/putrirokh/course-enrollment-api/actions/workflows/ci.yml/badge.svg)](https://github.com/putrirokh/course-enrollment-api/actions/workflows/ci.yml)

A REST API for course enrollment, built as a portfolio project with a strong focus on
**business-rule enforcement** and **automated testing**.

Courses have drafts, published states and seat limits. Students enroll, cancel, and
re-enroll - and every business rule is enforced by the API and proven by tests.
Version 2 adds SQLite persistence, authentication with roles, and pagination.

## Business rules

| # | Rule | Where it is enforced |
|---|------|----------------------|
| 1 | Users can create and manage courses | `src/routes/courses.ts` |
| 2 | Students can enroll in **published** courses only | `src/services/enrollmentService.ts` |
| 3 | No second **active** enrollment in the same course | `src/services/enrollmentService.ts`, asked via `hasActiveEnrollment()` |
| 4 | A course cannot exceed its capacity | `src/services/enrollmentService.ts` |
| 5 | Cancelled enrollments no longer count toward capacity | `countActiveEnrollments()` in `src/data/store.ts` |
| 6 | Courses with active enrollments cannot be deleted | `DELETE /courses/:id` guard |
| 7 | Capacity cannot be lowered below the active enrollment count | `src/services/courseService.ts` |
| 8 | Only **admins** may create, update or delete courses | `requireAdmin` in `src/middleware/auth.ts` |

## Tech stack

- **Node.js + Express 5 + TypeScript** (strict mode) - the API
- **SQLite** via Node's built-in `node:sqlite` module - data survives server
  restarts (new in v2; zero database dependencies)
- **Authentication** - session tokens, passwords hashed with the built-in
  `scrypt` (no auth libraries, new in v2)
- **Mocha + Chai + Axios** - automated tests (unit and integration)
- **Mochawesome** - HTML test reports
- **Grafana k6** - the performance suite in `perf/` (smoke + load, see below)
- **GitHub Actions** - typecheck + full test suite on every push (Node 22 & 24)

## Requirements

- Node.js **22.5+** (for the built-in SQLite module). LTS 22 or 24 recommended -
  CI runs on both LTS lines.
- You will see `ExperimentalWarning: SQLite` on startup. Harmless - the module
  works; the warning disappears once Node stabilizes the API.

## Quick start

```bash
npm install

npm run dev          # start in dev mode (auto-reload) -> http://localhost:3000

npm run build        # compile TypeScript to dist/
npm start            # run the compiled version

npm test             # run all tests (unit + integration)
npm run test:unit    # only unit tests (fast, no HTTP)
npm run test:integration  # only integration tests (spins up the app)
npm run test:report  # all tests + HTML report -> mochawesome-report/mochawesome.html
npm run typecheck    # type-check src AND test code
```

### Environment variables (all optional)

| Variable | Default | Purpose |
|----------|---------|---------|
| `DB_PATH` | `./courses-api.sqlite3` | Where the SQLite database file lives |
| `ADMIN_EMAIL` | `admin@example.com` | Login of the seeded admin account |
| `ADMIN_PASSWORD` | `admin123456` | Password of the seeded admin - **change these in any real deployment** |
| `PORT` | `3000` | HTTP port |

Set them in PowerShell before starting: `$env:ADMIN_PASSWORD = "long-password"`.

### The database

- Stored in `courses-api.sqlite3` in the project root (git-ignored - it is
  data, not code).
- Automated tests ALWAYS run against a throwaway in-memory database, so
  `npm test` never touches real data.
- Delete the file for a factory reset - the seed below re-runs on the next
  start when the database is empty.

## API reference

Errors always come back as JSON: `{ "error": "human-readable message" }`.

### Authentication (new in v2)

| Method | Path | Body | Success | Errors |
|--------|------|------|---------|--------|
| POST | `/auth/register` | `{ name, email, password (min 8 chars) }` | `201` `{ token, user }` (role `student`) | `400` invalid, `409` email exists |
| POST | `/auth/login` | `{ email, password }` | `200` `{ token, user }` | `400`, `401` (unknown email and wrong password return the SAME message) |
| GET | `/auth/me` | Bearer token | `200` user | `401` |

Passwords are hashed with salted `scrypt`; the hash never leaves the server.
Use the token on protected endpoints:

```
Authorization: Bearer <token>
```

Roles: **admin** (course management) and **student** (self-service
registration). The admin account comes from the seed - log in with
`ADMIN_EMAIL` / `ADMIN_PASSWORD`.

### Pagination (new in v2)

Every list endpoint accepts:

| Param | Rules | Default |
|-------|-------|---------|
| `limit` | integer 1..100 | 20 |
| `offset` | integer >= 0 | 0 |

and responds with the envelope:

```json
{
  "data": [ "one page of results" ],
  "pagination": { "total": 137, "limit": 20, "offset": 0 }
}
```

`total` counts EVERYTHING matching the filters - not just this page - so
clients can render "page 2 of 3" truthfully. An out-of-range `offset` is a
valid empty page (`200`), not an error. Malformed values are `400`.

### Courses

| Method | Path | Auth | Body / Query | Success | Errors |
|--------|------|------|--------------|---------|--------|
| POST | `/courses` | admin | `{ title, capacity, description? }` | `201` (status `draft`) | `400`, `401`, `403` |
| GET | `/courses` | public | `?status=draft\|published` + pagination | `200` page | `400` bad filter/params |
| GET | `/courses/:id` | public | - | `200` course | `404` |
| PATCH | `/courses/:id` | admin | `{ title?, description?, capacity?, status? }` | `200` | `400`, `401`, `403`, `404`, `409` rule 7 |
| DELETE | `/courses/:id` | admin | - | `204` | `401`, `403`, `404`, `409` rule 6 |
| GET | `/courses/:id/enrollments` | public | pagination | `200` page | `404` unknown id |

### Students

| Method | Path | Auth | Body / Query | Success | Errors |
|--------|------|------|--------------|---------|--------|
| POST | `/students` | public | `{ name, email }` | `201` | `400`, `409` duplicate email |
| GET | `/students` | public | pagination | `200` page | - |

### Enrollments

| Method | Path | Auth | Body / Query | Success | Errors |
|--------|------|------|--------------|---------|--------|
| POST | `/enrollments` | public | `{ studentId, courseId }` | `201` (status `active`) | `400`, `404` unknown ids, `409` rules 2-4 |
| POST | `/enrollments/:id/cancel` | public | - | `200` (status `cancelled`) | `404`, `409` already cancelled |
| GET | `/enrollments` | public | `?studentId=` `?courseId=` (combinable) + pagination | `200` page | - |

Enrollment lifecycle: `active -> cancelled` (one-way; enroll again to come
back). Cancelled enrollments stay in history and free their seat (rule 5).

## Try it (PowerShell, while the server runs)

```powershell
Invoke-RestMethod http://localhost:3000/health

# Log in as the seeded admin (dev defaults)
$login = Invoke-RestMethod http://localhost:3000/auth/login -Method Post `
  -ContentType "application/json" `
  -Body '{"email":"admin@example.com","password":"admin123456"}'
$admin = @{ Authorization = "Bearer $($login.token)" }

# Create a course, then publish it (admin only)
$course = Invoke-RestMethod http://localhost:3000/courses -Method Post `
  -ContentType "application/json" -Headers $admin `
  -Body '{"title":"Intro to SQL","capacity":20}'
Invoke-RestMethod "http://localhost:3000/courses/$($course.id)" -Method Patch `
  -ContentType "application/json" -Headers $admin `
  -Body '{"status":"published"}'

# A student already exists from the dev seed - enroll them
$student = (Invoke-RestMethod http://localhost:3000/students).data[0]
$enrollBody = '{"studentId":"' + $student.id + '","courseId":"' + $course.id + '"}'
Invoke-RestMethod http://localhost:3000/enrollments -Method Post `
  -ContentType "application/json" -Body $enrollBody

# Every list is paginated
Invoke-RestMethod "http://localhost:3000/courses?limit=10&offset=0"

# Course writes need the admin; without the header you get 401
Invoke-RestMethod http://localhost:3000/courses -Method Post `
  -ContentType "application/json" -Body '{"title":"Nope","capacity":5}'
```

## How it is built

```
src/
├── server.ts                  # entry point: opens the DB, seeds, listens
├── app.ts                     # the Express app (no listen - so tests can import it)
├── types.ts                   # Course, Student, Enrollment, User, Session + input types
├── errors.ts                  # HttpError - one class for all expected failures
├── middleware/
│   ├── errorHandler.ts        # central handler: HttpError -> status+JSON, bugs -> 500
│   └── auth.ts                # requireAuth / requireAdmin gates (rule 8)
├── data/
│   ├── db.ts                  # SQLite connection + schema (new in v2)
│   ├── store.ts               # the data layer: every query lives here
│   └── seed.ts                # dev data + admin account (idempotent)
├── routes/
│   ├── auth.ts  courses.ts  students.ts  enrollments.ts  health.ts
├── services/
│   ├── authService.ts         # hashing, register, login, tokens (new in v2)
│   ├── courseService.ts       # the course business rules (rule 7)
│   └── enrollmentService.ts   # the enrollment business rules (rules 2-4)
└── utils/
    └── pagination.ts          # ?limit/?offset validation + response envelope (v2)
```

The layering rule: **routes** translate HTTP to function calls and back,
**services** decide what is allowed (the rules), the **store** does the data
work, and **utils** parse shared request input. Business rules live in
exactly one place, so they are easy to find and hard to bypass.

## Testing approach

- **Unit tests** (`test/unit/`) exercise functions directly with fake inputs -
  the error handler, both services, the pagination parser and the data layer's
  foreign keys run with no server at all.
- **Integration tests** (`test/integration/`) talk to the real app over HTTP via
  Axios, on a random free port, with the database reset before every test.
- Every business rule is tested twice: once at the unit level (the logic is
  correct) and once over HTTP (a real client gets the right status code).
- `npm run test:report` produces an HTML report of the full run.
- CI runs `npm run typecheck` + the full suite on Node 22 and Node 24 for
  every push and pull request (badge at the top).

## Performance testing (Grafana k6)

The repo also carries a full [k6 performance suite](perf/README.md) -
smoke tests for after any change, six load scenarios, and a results log
where every recorded run keeps its numbers:

- **Run it:** `.\perf\reset-db.ps1`, start the server with
  `$env:DB_PATH = "perf.sqlite3"`, then `k6 run perf/load/reads-baseline.js`.
  Exit code 0 means every threshold held.
- **The numbers:** [perf/RESULTS.md](perf/RESULTS.md) is the chronological
  log, one row per recorded run - and its threshold register derives every
  pass/fail gate from measured baselines rather than guesses.
- **The findings:** [perf/FINDINGS.md](perf/FINDINGS.md) tells the four
  stories the measurements uncovered: a login costs ~150 GETs of scrypt
  work; one synchronous SQLite connection means one writer (reads run
  3.5x slower inside a mixed workload than alone); unindexed rule checks
  turn table growth into latency (reproduced across two protocols); and
  OFFSET pagination makes a deep page 2.4x slower at half the throughput.
  Those numbers are why cursor pagination and rate limiting sit on the
  v3 list below.

## Ideas for version 3

- JWTs / refresh tokens / password reset
- Link logged-in users to enrollments ("enroll myself")
- An explicit publish endpoint (`POST /courses/:id/publish`) + status history
- Cursor-based pagination for very large lists
- Rate limiting and request logging
- A deployment guide (HTTPS, process manager, backups)
