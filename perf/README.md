# Performance suite - Grafana k6

k6 performance tests for the Course Enrollment API, built as a
learning project: each phase introduced exactly one new idea, and
every number in the suite came from a recorded run. The distilled
results live in [RESULTS.md](RESULTS.md) - start there for the
findings and the threshold register. This file explains how to run
the suite and how it is put together.

## Prerequisites

- **k6 v0.50.0** - the Go binary (`k6 version` to check). The scripts
  are plain ES modules; k6 runs them without Node. They are written in
  conservative JavaScript on purpose: v0.50 does not parse the newest
  syntax (no `??`, no optional chaining - both bit us; see the
  comments in `lib/config.js`).
- **Node.js** - to run the API itself and `perf/compare.js`. Not to
  run the tests.
- **PowerShell** - `reset-db.ps1` is a Windows script (it deletes
  exactly one file, `perf.sqlite3`; the dev database is never touched).

## The 60-second version

```powershell
# 1. Fresh database - the next server start re-seeds it.
.\perf\reset-db.ps1

# 2. Start the API pointed at the perf database (terminal 1).
$env:DB_PATH = "perf.sqlite3"; npm run dev

# 3. Smoke it, then load it (terminal 2).
k6 run perf/smoke/health.js
k6 run perf/load/reads-baseline.js
```

Exit code 0 means every threshold held; 99 means a threshold was
crossed; 107 means the script itself is broken. Every run prints a
compact report and saves its full metrics to `perf/results/`.

One routine rule the hard way taught us: **stop the server before
resetting** - SQLite holds the database file open, and the delete
fails while it runs.

## What lives where

```text
perf/
├── README.md            <- this file
├── RESULTS.md           <- the numbers log + threshold register
├── reset-db.ps1         <- deletes perf.sqlite3 (never the dev database)
├── compare.js           <- node perf/compare.js <before.json> <after.json>
├── lib/
│   ├── config.js        <- base URL + admin credentials from env vars
│   ├── api.js           <- every API operation as a request helper
│   └── summary.js       <- handleSummary: save evidence, print report
├── smoke/               <- does it work at all? (1 VU, seconds)
│   ├── health.js        <- GET /health
│   ├── reads.js         <- every read endpoint + list-envelope checks
│   ├── auth.js          <- login once, prove the token works
│   └── write-chain.js   <- create -> publish -> enroll -> cancel
├── load/                <- how well under pressure? (5 VUs, ~2 min each)
│   ├── reads-baseline.js    <- the yardstick: GET /courses
│   ├── pagination.js        <- page size and offset depth
│   ├── students-write.js    <- the write throughput plateau
│   ├── enroll-flow.js       <- the growth curve (run twice, no reset)
│   ├── auth-load.js         <- the scrypt surprise (CPU-bound login)
│   └── mixed-profile.js     <- 80/15/5 blend with per-endpoint tags
└── results/             <- run evidence, one JSON per run (gitignored)
```

## Smoke vs load

The four SMOKE scripts ask *does it work?* - one virtual user, a
handful of iterations, seconds of runtime, correctness checks on every
response body. Use them after any API change.

The six LOAD scripts ask *how well does it work under pressure?* -
five virtual users looping for about two minutes against a fresh
database, producing the numbers in RESULTS.md. Each isolates ONE
behavior, because blended numbers describe nothing; the exception is
`mixed-profile.js`, which blends ON PURPOSE and uses tags to keep the
per-endpoint view.

## The shared library

Requests live in ONE place, the same instinct as the API's own
`src/data/store.ts`: a fix lands everywhere at once, and no script
re-implements login.

- **`lib/config.js`** - `BASE_URL`, admin email and password, all
  overridable through environment variables (`__ENV`).
- **`lib/api.js`** - every endpoint the suite needs as a request
  helper (`login`, `createStudent`, `enroll`, ...), plus
  `uniqueEmail()` - collision-proof test emails, after duplicate-email
  409s cost us 152 failed requests once. Helpers take an optional
  final `tags` argument (used by the mixed profile). Checks are NOT
  in the library - each scenario keeps its own, next to its logic.
- **`lib/summary.js`** - the `handleSummary` hook every script
  exports: saves the full metrics JSON to `perf/results/` and prints
  a compact text report in place of k6's default summary.

## Environment variables

| Variable | Default | Used by | Meaning |
|----------|---------|---------|---------|
| `BASE_URL` | `http://localhost:3000` | all | where the API lives |
| `ADMIN_EMAIL` | `admin@example.com` | auth scenarios | seeded admin account |
| `ADMIN_PASSWORD` | `admin123456` | auth scenarios | seeded admin password |
| `VARIANT` | `default` | pagination.js | `default` / `bigpage` / `deep` |
| `VUS` | `5` | auth-load.js | concurrency for the CPU-bound pair |
| `FILLER_STUDENTS` | `5000` | pagination.js | table size the setup tops up to |

## Thresholds

Every threshold is derived, not guessed: `1.5x` the worst recorded
p(95) (with the measured ~2.3x ambient-variance factor folded in
where only one run exists), plus a `checks > 99%` gate and a
`http_req_failed < 1%` gate everywhere. The full derivation table is
the **threshold register** in [RESULTS.md](RESULTS.md); the arithmetic
also sits as a comment next to each threshold in the script itself.

## The experiments

Three scenarios are designed as TWO-run protocols - run the pair, then
let the evidence files answer:

```powershell
# 1. Pagination: page size and offset depth (one 5,000-row table).
k6 run -e VARIANT=default perf/load/pagination.js
k6 run -e VARIANT=bigpage perf/load/pagination.js
k6 run -e VARIANT=deep    perf/load/pagination.js

# 2. Login: the CPU-bound proof - more users must NOT add throughput.
k6 run -e VUS=5 perf/load/auth-load.js
k6 run -e VUS=1 perf/load/auth-load.js

# 3. Growth curve: run twice, NO reset in between.
k6 run perf/load/enroll-flow.js
k6 run perf/load/enroll-flow.js
node perf/compare.js "perf/results/<fresh>.json" "perf/results/<grown>.json"
```

`compare.js` prints both runs side by side with after/before ratios;
evidence filenames sort by timestamp, so oldest = fresh, newest =
grown. Expect the growth signature: latency ratio above 1x, throughput
ratio below 1x.

## Reading the results

[RESULTS.md](RESULTS.md) is a chronological log, one row per recorded
run, produced by the same routine every time. Absolute numbers are
specific to one laptop - the comparisons BETWEEN rows are the point.
The methodology header lists the caveats that matter most, the biggest
being ambient machine variance: two identical runs an hour apart have
differed by up to 2.3x on this hardware, so a snug threshold that trips
on a slow day gets a rerun before a diagnosis.
