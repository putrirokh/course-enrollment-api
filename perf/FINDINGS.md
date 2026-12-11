# Findings - what the performance suite discovered

Four stories from the recorded runs, told with their numbers. Every
number traces to a row in [RESULTS.md](RESULTS.md); the derivation of
every test gate is in the threshold register there, and
[README.md](README.md) explains how to reproduce any run.

The ground rules, so the numbers are read honestly:

- One laptop, localhost, k6 v0.50.0, the same routine every run
  (fresh database, server with `DB_PATH=perf.sqlite3`, 5 virtual
  users unless noted). Absolute numbers belong to this machine; the
  COMPARISONS are the portable part.
- Ambient machine variance is real: identical runs an hour apart have
  differed by up to ~2.3x - uniformly, everything slowing together.
  The conclusions below rest on within-run and cross-protocol
  patterns, never on any single absolute number.

---

## 1. A login costs about 150 GETs - scrypt is doing its job

The auth load scenario ran the same login at two concurrency levels.
Five users produced FEWER logins per second than one, while latency
ballooned five-fold:

| config | logins/s | avg latency | p(95) |
|--------|----------|-------------|-------|
| 5 virtual users | 6.95 | 575 ms | 819 ms |
| 1 virtual user | 8.21 | 120 ms | 144 ms |

That is the definitive CPU-bound signature: extra users form a queue,
they do not add capacity. The arithmetic closes the case - one login
costs ~120 ms of scrypt work, so the ceiling is ~8 logins/s on one
core, and both runs land on it.

**The pricing line:** the reads baseline did 1,215 requests/s. A
login costs ~120 ms of pure CPU, so per unit of server work one login
is worth roughly **150 GETs**. This is not a defect: scrypt is a
memory-and-CPU-hard function with a fresh salt per verification,
chosen so that a leaked password file resists brute-forcing. The bill
arrives on every login by design.

Two side observations worth their own line:

- Every successful login inserts a PERMANENT session row - tokens
  never expire and there is no logout endpoint yet. Two runs
  accumulated ~1,600 rows. A soak test (stretch goal 6.3) would make
  the accumulation visible over hours.
- The placeholder threshold `p(95)<500` passed at 1 VU and crossed at
  5 VUs - same scenario, flipped verdict. That accident is why the
  threshold register exists (see "What the testing itself taught").

**What would fix it:** nothing about scrypt - weakening it weakens
security. The design answers are rate limiting on login endpoints and
session expiry so the sessions table cannot grow forever.

---

## 2. One writer, really - the event loop serializes everything

The API talks to SQLite through ONE synchronous connection
(`node:sqlite` `DatabaseSync`) on Node's single event loop. Five
concurrent writers therefore execute one insert at a time - they
queue at the event loop, not at SQLite.

The evidence is a plateau: POST /students under 5 virtual users did
154 inserts/s on a fast machine day and 69/s on a slow one - near the
single-writer rate either way, never scaling with users. Writes were
also the latency story of the mixed profile:

- Reads measured alone: **5.5 ms p(95)** (the 3.1 baseline).
- The same reads inside the 80/15/5 mix: **~19 ms p(95)** - about
  **3.5x slower**, not because reads got slower but because every
  read queues behind in-flight writes on the shared loop.
- Within the same run, writes sat at ~1.35x read latency
  (25.7 ms vs 19.1 ms p(95)) - visible only because the mixed
  profile tags each endpoint.

**What would fix it:** WAL mode would let reads proceed during write
locks; a pooled async driver (or a real database server) would stop
serializing at the loop entirely. At the tested scale the ceiling is
distant; at 100x traffic it is the wall this API hits first.

---

## 3. Tables grow, scans grow: the unindexed growth curve

Before inserting an enrollment, the service asks two questions -
"does this student already have an active enrollment?" (rule 3) and
"is the course under capacity?" (rule 4). Neither query has an index
that serves it, so both scan the whole enrollments table; the
duplicate-email check (`lower(email) = lower(?)`) also defeats the
UNIQUE index on email, scanning the growing students table on every
sign-up. Prediction: latency climbs with table size.

Two protocols tested it, at two scales:

| protocol | table growth | p(95) | throughput |
|----------|-------------|-------|------------|
| 3.4 pair | 4.2k -> 7.9k rows (~x1.9) | 69.58 -> 77.76 ms (+12%) | 39.5 -> 35.3 flows/s (-11%) |
| 4.3 pair | 2 -> 8,709 students (one session) | 59.95 -> 76.97 ms (x1.28) | 45.54 -> 37.18 flows/s (x0.82) |

The repeatability gem: the grown-table p(95) measured **76.97 ms**
days after **77.76 ms** - within 1% on the same endpoint, different
protocol, different day. The curve reproduces.

**What would fix it:** an index on `lower(email)` for the duplicate
check, composite indexes on enrollments `(studentId, status)` and
`(courseId, status)` for the rule checks - and keyset pagination so
list depth stops mattering (next finding). This is exactly stretch
goal 6.4: make the change, rerun the pair, put the before/after
numbers in this table's next row.

---

## 4. OFFSET pagination: the deep page costs 2.4x and half the throughput

Every list endpoint answers with TWO queries - the page itself and a
`COUNT(*)` over everything matching the filter. And `OFFSET` makes
SQLite physically walk past every skipped row: SQL has no "jump to
row 4,980". Three variants of GET /students, same 5,000-row table:

| variant | p(95) | throughput | vs default |
|---------|-------|------------|------------|
| default (limit 20, offset 0) | 3.63 ms | 1,349 req/s | - |
| bigpage (limit 100) | 7.70 ms | 973 req/s | 2.1x slower, -28% throughput, **1.2 GB received in one run** |
| deep (limit 20, offset 4980) | 8.86 ms | 624 req/s | 2.4x slower, -54% throughput |

The deep page is the same 20 rows as the default page - only the
walk to reach them got longer. The big page shows the other axis:
payload size is its own tax (1.2 GB moved in two minutes, on
localhost).

**What would fix it:** keyset (cursor) pagination -
`WHERE id > :lastSeenId LIMIT 20` - makes page depth irrelevant to
cost. For the count, cache it or stop returning it for very large
tables; clients paginating forward rarely need an exact total.

---

## What the testing itself taught

The meta-findings - about load testing, not about the API:

- **Checks count, thresholds gate.** For four phases a fast-but-wrong
  response failed a check counter while the run stayed green; task
  4.2 added `checks > 99%` so correctness fails runs.
- **Placeholder thresholds betray you.** The early `p(95)<500` guess
  passed at 1 VU and crossed at 5 VUs - same scenario, opposite
  verdicts. Thresholds must be derived per scenario from measured
  baselines; the register in RESULTS.md is that derivation, and each
  gate's arithmetic also lives beside it in the script.
- **Averages hide.** scrypt's 120 ms hid completely inside blended
  averages until login ran alone (finding 1); the mixed profile's
  blended p(95) of 21.47 ms concealed a 2.4x spread between its
  fastest and slowest endpoints. Tags turned one number into a table.
- **Test bugs are performance findings too.** The first students-write
  run failed 0.93% of requests - 152 duplicate-email 409s caused not
  by the API but by `Date.now() + __VU + __ITER` colliding when k6
  reuses VU slots (with `__ITER` reset) and the Windows clock repeats
  within its ~15 ms tick. The fix reads `iterationInTest` from
  `k6/execution` - a counter that never resets - and the clean rerun
  verified against database row counts.
- **The same data has two shapes.** `--summary-export` flattens
  metric values onto the metric; `handleSummary` nests them under
  `.values`. The first evidence report printed `undefined` for every
  metric before that was learned (and written down in
  `lib/summary.js`).
- **Evidence over memory.** Every number above traces to a JSON file
  in `perf/results/` or a row in RESULTS.md - saved by the suite
  itself, compared by `perf/compare.js`, never copied from a terminal
  that has since scrolled away.
