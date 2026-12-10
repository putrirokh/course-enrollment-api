# Course Enrollment API

A REST API for course enrollment, built as a portfolio project with a strong focus on
**business-rule enforcement** and **automated testing**.

Courses have drafts, published states and seat limits. Students enroll, cancel, and
re-enroll - and every business rule is enforced by the API and proven by tests.

## Business rules

| # | Rule | Where it is enforced |
|---|------|----------------------|
| 1 | Users can create and manage courses | `src/routes/courses.ts` |
| 2 | Students can enroll in **published** courses only | `src/services/enrollmentService.ts` |
| 3 | No second **active** enrollment in the same course | `src/services/enrollmentService.ts` |
| 4 | A course cannot exceed its capacity | `src/services/enrollmentService.ts` |
| 5 | Cancelled enrollments no longer count toward capacity | `countActiveEnrollments()` in `src/data/store.ts` |
| 6 | Courses with active enrollments cannot be deleted | `DELETE /courses/:id` guard |

## Tech stack

- **Node.js + Express 5 + TypeScript** (strict mode) - the API
- **In-memory storage** - data lives in plain arrays behind a data-layer module;
  it resets when the server restarts (fine for version 1)
- **Mocha + Chai + Axios** - automated tests (unit and integration)
- **Mochawesome** - HTML test reports

## Quick start

Requires Node.js 18+.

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

**Database (new in v2):** storage moves to SQLite (`src/data/db.ts`). The server
opens the file `courses-api.sqlite3` in the project root (git-ignored) - set the
`DB_PATH` environment variable to choose a different location. Automated tests
always run against a throwaway in-memory database, so `npm test` never touches
real data.

Try it (PowerShell, while the server runs):

```powershell
Invoke-RestMethod http://localhost:3000/health
Invoke-RestMethod http://localhost:3000/courses -Method Post -ContentType "application/json" `
  -Body '{"title":"Intro to SQL","capacity":20}'
```

## API reference

Errors always come back as JSON: `{ "error": "human-readable message" }`.

### Courses

| Method | Path | Body | Success | Errors |
|--------|------|------|---------|--------|
| POST | `/courses` | `{ title, capacity, description? }` | `201` created (status `draft`) | `400` invalid input |
| GET | `/courses` | - (`?status=draft\|published`) | `200` list | `400` bad filter |
| GET | `/courses/:id` | - | `200` course | `404` unknown id |
| PATCH | `/courses/:id` | `{ title?, description?, capacity?, status? }` | `200` updated | `400`, `404` |
| DELETE | `/courses/:id` | - | `204` no content | `404` unknown id, `409` rule 6 |
| GET | `/courses/:id/enrollments` | - | `200` list (may be empty) | `404` unknown id |

### Students

| Method | Path | Body | Success | Errors |
|--------|------|------|---------|--------|
| POST | `/students` | `{ name, email }` | `201` created | `400` invalid input, `409` email already exists |
| GET | `/students` | - | `200` list | - |

### Enrollments

| Method | Path | Body | Success | Errors |
|--------|------|------|---------|--------|
| POST | `/enrollments` | `{ studentId, courseId }` | `201` enrollment (status `active`) | `400` invalid input, `404` unknown student/course, `409` rules 2-4 |
| POST | `/enrollments/:id/cancel` | - | `200` enrollment (status `cancelled`) | `404` unknown id, `409` already cancelled |
| GET | `/enrollments` | - (`?studentId=`, `?courseId=`, combinable) | `200` list (may be empty) | - |

Enrollment lifecycle: `active -> cancelled` (one-way; enroll again to come back).
Cancelled enrollments stay in history and free their seat (rule 5).

## How it is built

```
src/
├── server.ts                  # entry point: seeds dev data, listens on a port
├── app.ts                     # the Express app (no listen - so tests can import it)
├── types.ts                   # Course, Student, Enrollment + input types
├── errors.ts                  # HttpError - one class for all expected failures
├── middleware/
│   └── errorHandler.ts        # central handler: HttpError -> status+JSON, bugs -> 500
├── data/
│   ├── db.ts                  # SQLite connection + schema (new in v2)
│   ├── store.ts               # in-memory data layer (arrays + functions)
│   └── seed.ts                # development seed data
├── routes/
│   ├── courses.ts  students.ts  enrollments.ts
└── services/
    └── enrollmentService.ts   # the business rules (rules 2-5)
```

The layering rule: **routes** translate HTTP to function calls and back,
the **service** decides what is allowed, the **store** does the data work.
Business rules live in exactly one place, so they are easy to find and hard to bypass.

## Testing approach

- **Unit tests** (`test/unit/`) exercise functions directly with fake inputs -
  the error handler and the enrollment rules run with no server at all.
- **Integration tests** (`test/integration/`) talk to the real app over HTTP via Axios,
  on a random free port, with the store reset before every test.
- Every business rule is tested twice: once at the unit level (the logic is correct)
  and once over HTTP (a real client gets the right status code).
- `npm run test:report` produces an HTML report of the full run.

## Ideas for version 2

- Real persistence (SQLite + an ORM) - only `src/data/store.ts` would need to change
- Authentication (who may publish or delete courses?)
- Pagination and filtering for large lists
- Lowering a course capacity below its active enrollment count (currently allowed - a
  documented v1 limitation)
- CI with GitHub Actions running the test suite on every push
