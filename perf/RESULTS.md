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
