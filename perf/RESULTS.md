# Performance results log

Raw numbers from every load scenario in this suite.

## How to read this file

- Every row is produced by the SAME routine: a fresh perf database
  (`perf/reset-db.ps1`), the server started with
  `$env:DB_PATH = "perf.sqlite3"; npm run dev`, k6 v0.50.0, everything
  on localhost. Absolute numbers are specific to one machine - the
  value of this table is the COMPARISONS between rows.
- p(95) = 95 percent of requests finished faster than this.
- Throughput = requests per second, across the whole run.
- "Failed" is k6's http_req_failed rate: non-2xx/3xx responses or
  connection errors.

## Threshold register (task 4.2)

Every gate in the suite is DERIVED from the rows below, not guessed.
The policy, in four rules:

1. `http_req_failed < 1%` everywhere. Every scenario is designed so
   that all of its requests SHOULD succeed - duplicate emails are
   engineered out by `uniqueEmail()`, and the load scenarios design out
   every enrollment rejection (rules 2-4). THE 409 POLICY: a 4xx in
   these scenarios is a test-design bug or an API regression, so it
   fails the run. If a future scenario deliberately tests rejection
   paths (e.g. re-enrolling a cancelled enrollment), it must assert the
   expected 409 with explicit checks (`r.status === 409`) and NOT count
   it in http_req_failed - expected rejections must never masquerade
   as failures.
2. `checks > 99%` wherever checks exist: correctness gates the run,
   not just the transport. A fast wrong answer must fail.
3. Duration budget = `1.5 x worst recorded p(95)`, rounded up. Where
   only ONE run exists, the ambient-variance factor measured in task
   3.3 (~2.3x between runs) is folded in first: `1.5 x 2.3 x recorded`.
   On a slow machine day a snug gate can trip - rerun before
   diagnosing.
4. Smoke tests use two tripwire tiers instead of per-scenario budgets:
   250 ms (reads-only) and 750 ms (any run containing a login - scrypt's
   worst recorded single login is 206 ms).

| Scenario | Duration budget | Derivation | Extra gates |
|----------|-----------------|------------|-------------|
| smoke/health.js | p(95) < 250ms | reads-only tripwire tier | checks > 99% |
| smoke/reads.js | p(95) < 250ms | reads-only tripwire tier | checks > 99% |
| smoke/auth.js | p(95) < 750ms | login tier: 206ms worst x 2.3 x 1.5 = 711 | checks > 99% |
| smoke/write-chain.js | p(95) < 750ms | login tier (one setup login per run) | checks > 99% |
| load/reads-baseline.js | p(95) < 20ms | 5.5 (3.1, single run) x 2.3 x 1.5 = 19 | checks > 99% |
| load/pagination.js | p(95) < 35ms | 8.86 deep (3.2, single day) x 2.3 x 1.5 = 30.6 | checks > 99% |
| load/students-write.js | p(95) < 140ms | 89.99 (3.3 slow-day clean run) x 1.5 = 135 | checks > 99% |
| load/enroll-flow.js | p(95) < 120ms | 77.76 (3.4 grown table) x 1.5 = 117 | checks > 99% |
| load/auth-load.js | p(95) < 1250ms | 819.28 (3.5, 5 VUs - latency is queueing) x 1.5 = 1229 | iterations rate > 5/s; checks > 99% |
| load/mixed-profile.js | reads p(95) < 45ms | 27.66 (4.1 exploratory, worst read) x 1.5 = 41.5 | checks > 99% |
| load/mixed-profile.js | writes p(95) < 90ms | 25.66 (4.1 official, single run of write data) x 2.3 x 1.5 = 88.5 | checks > 99% |

The auth-load throughput floor deserves its note: at least 5 logins/s
must survive regardless of the VU count. Recorded 6.95/s at 5 VUs and
8.21/s at 1 VU. If scrypt's cost ever rises (or the endpoint regresses),
this trips first - and it trips no matter how many users are thrown at
the problem, which is exactly the property a CPU-bound endpoint needs
from a gate.

| Date | Task | Scenario | VUs | Requests | p(95) ms | Throughput req/s | Failed | Notes |
|------|------|----------|-----|----------|----------|------------------|--------|-------|
| 2026-12-11 | 3.1 | GET /courses (baseline) | 5 | 127,607 | 5.5 | 1,215 | 0.00% | ramp 0-5 over 30s, hold 1m, down 15s; avg 2.98ms, max 37.5ms; 95 MB received |
| 2026-12-11 | 3.2 | GET /students default page | 5 | 209,810 | 3.63 | 1,349 | 0.00% | 5,000-row table; avg 1.97ms; page+COUNT queries |
| 2026-12-11 | 3.2 | GET /students limit=100 | 5 | 102,162 | 7.70 | 973 | 0.00% | same table; 1.2 GB received - big pages cost bandwidth |
| 2026-12-11 | 3.2 | GET /students offset=4980 | 5 | 65,507 | 8.86 | 624 | 0.00% | last full page; OFFSET walks 4,980 rows first; avg 5.63ms |
| 2026-12-11 | 3.3 | POST /students (first attempt) | 5 | 16,214 | 45.87 | 154 | 0.93% | 152 dup-email 409s - test bug in uniqueEmail, fixed after; run kept for the record |
| 2026-12-11 | 3.3 | POST /students (clean rerun) | 5 | 7,286 | 89.99 | 69 | 0.00% | avg 56.35ms; uniform ~2.3x slower than attempt 1 - ambient laptop variance, flag for findings; writes plateau near single-writer rate |
| 2026-12-11 | 3.4 | enroll flow, fresh table (0-4.2k rows) | 5 | 8,311 | 69.58 | 39.5 flows/s | 0.00% | 2 requests per flow; all 409 sources designed out; iteration p95 140.21ms |
| 2026-12-11 | 3.4 | enroll flow, grown table (4.2-7.9k rows) | 5 | 7,431 | 77.76 | 35.3 flows/s | 0.00% | same server, no reset; table ~1.9x bigger -> p95 +12%, throughput -11% - unindexed rule checks confirmed |
| 2026-12-11 | 3.5 | POST /auth/login, 5 VUs | 5 | 730 | 819.28 | 6.95 | 0.00% | CPU-bound: ~120ms scrypt per login, 5 users queue (avg 575ms = ~5x scrypt cost); placeholder p95 threshold crossed (exit 99) |
| 2026-12-11 | 3.5 | POST /auth/login, 1 VU | 1 | 863 | 144.45 | 8.21 | 0.00% | ~120ms scrypt per login; five users add NO throughput - CPU-bound proof; a login costs ~150 GETs |
| 2026-12-11 | 4.1 | mixed profile (exploratory run) | 5 | 30,224 | 31.43 | 287 | 0.00% | 80/15/5 weighted blend with endpoint tags; write tags had no thresholds and v0.50 exports NO sub-metric without one, so write latencies are missing from this run; kept as repeatability check; dice mix verified by DB row counts: 80.26 / 14.91 / 4.83 percent |
| 2026-12-11 | 4.1 | mixed profile (official) | 5 | 51,258 | 21.47 | 488 | 0.00% | per-endpoint p95: reads 19.06-19.23, students-create 25.66, enroll 25.05 - writes ~1.35x reads within the run; reads inside the mix are ~3.5x their reads-only baseline (3.1: 5.5ms) - cross-day comparison, ambient-variance caveat applies; whole run 1.7x faster than the exploratory run an hour earlier; dice mix 80.02 / 14.92 / 5.06 percent |
| 2026-12-11 | 4.3 | enroll flow, fresh table (2 students) | 5 | 9,589 | 59.95 | 91.11 | 0.00% | 4,793 flows at 45.54/s; first row recorded from handleSummary evidence via perf/compare.js instead of the terminal |
| 2026-12-11 | 4.3 | enroll flow, grown table (2 -> 8,709 students across the pair) | 5 | 7,821 | 76.97 | 74.38 | 0.00% | 3,909 flows at 37.18/s; compare verdict: p95 x1.28, throughput x0.82 - growth curve reproduces on one server session; grown p95 76.97 within 1 percent of 3.4's 77.76; row arithmetic exact: 2 + 4,793 + 3,909 + 5 smoke rows = 8,709 students; all four smokes green post-load on the same server |
