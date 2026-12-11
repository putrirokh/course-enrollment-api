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
