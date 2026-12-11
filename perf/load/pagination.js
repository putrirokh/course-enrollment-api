// Task 3.2 - the pagination experiment: what does page size and depth cost?
//
// Every list endpoint answers with TWO SQL queries per request: the page
// itself, and a COUNT(*) of everything matching. And OFFSET makes SQLite
// physically walk past every skipped row - there is no "jump to row
// 5000" in SQL. Prediction to test: the deep page costs the most, the
// big page costs more than the default, and both differences grow with
// table size.
//
// ONE script, THREE runs - pick the variant per run with -e:
//   k6 run -e VARIANT=default perf/load/pagination.js   (limit 20, offset 0)
//   k6 run -e VARIANT=bigpage perf/load/pagination.js   (limit 100)
//   k6 run -e VARIANT=deep    perf/load/pagination.js   (last full page)
//
// THE EXPERIMENT NEEDS DATA. A deep offset is meaningless over 2 seeded
// students, so setup() tops the students table up to 5,000 rows. It is
// a top-up, not a blind flood: it reads the current total first, so the
// SECOND and THIRD runs (same server, same DB) seed nothing - every
// variant measures the exact same 5,000-row table.
//
// A seeding subtlety worth learning: inside setup()'s for-loop, __ITER
// never advances (it counts VU iterations, and setup is not one), and
// Date.now() alone can repeat within the same millisecond - so the seed
// emails embed the loop index. The library's uniqueEmail() is for
// per-iteration use, not for tight loops.
//
// Same stage profile as the 3.1 baseline, so profiles match when
// comparing rows in RESULTS.md.
//
// Run: k6 run -e VARIANT=... perf/load/pagination.js   (API must be up)

import http from "k6/http";
import { check } from "k6";

import { createStudent } from "../lib/api.js";
import { BASE_URL } from "../lib/config.js";
import { saveSummary } from "../lib/summary.js";

const VARIANT = __ENV.VARIANT || "default";
const FILLER_TARGET = Number(__ENV.FILLER_STUDENTS || "5000");
// The deep variant lands on the LAST FULL page: offset = total - 20.
// (Offset 5000 itself would return a valid EMPTY page - also a 200,
// the API answers "here are 0 rows" - but comparing an empty page to
// full pages would muddy the latency comparison.)
const DEEP_OFFSET = FILLER_TARGET - 20;

export const options = {
  stages: [
    { duration: "30s", target: 5 },
    { duration: "1m", target: 5 },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    // Task 4.2 - real thresholds (policy and register: perf/RESULTS.md).
    // One budget serves all three variants, sized for the worst: the
    // deep page recorded p(95) 8.86 ms x 2.3 ambient variance x 1.5
    // headroom = 30.6 -> 35. The default variant passes with ~10x
    // headroom; the big page sits between.
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<35"],
    checks: ["rate>0.99"],
  },
};

// The one thing that differs between variants: the query string.
const QUERY = {
  default: "",
  bigpage: "?limit=100",
  deep: `?limit=20&offset=${DEEP_OFFSET}`,
}[VARIANT];

const EXPECTED_PAGE_MAX = VARIANT === "bigpage" ? 100 : 20;

// Announce the variant once per run so the RESULTS.md row is unambiguous.
console.log(`pagination variant: ${VARIANT}, query: ${QUERY || "(none)"}`);

export function setup() {
  // How many students exist already? The pagination envelope's total
  // is exactly the number we need - the API counting its own table.
  const existing = http
    .get(`${BASE_URL}/students?limit=1`)
    .json("pagination.total");
  const needed = FILLER_TARGET - existing;
  console.log(
    `setup: ${existing} students exist, target ${FILLER_TARGET}, seeding ${Math.max(needed, 0)}`,
  );
  if (needed <= 0) {
    return;
  }

  const started = Date.now();
  for (let i = 0; i < needed; i++) {
    // Loop index in the email: unique even if two rows land in the
    // same millisecond (see the header comment for why uniqueEmail()
    // is not used here).
    const response = createStudent(
      "Pagination Filler",
      `filler-${Date.now()}-${i}@test.local`,
    );
    if (response.status !== 201) {
      // A half-seeded table would silently skew the experiment -
      // fail the run loudly instead.
      throw new Error(
        `student seed failed at row ${existing + i}: status ${response.status}`,
      );
    }
  }
  console.log(
    `setup: seeded ${needed} students in ${Math.round((Date.now() - started) / 1000)}s`,
  );
}

export default function () {
  const response = http.get(`${BASE_URL}/students${QUERY}`);
  check(response, {
    "students: status is 200": (r) => r.status === 200,
    "students: data is an array": (r) => Array.isArray(r.json("data")),
    "students: page size respected": (r) =>
      r.json("data").length <= EXPECTED_PAGE_MAX,
  });
  if (VARIANT === "deep") {
    // Proves the seed filled enough rows: a full page must come back.
    check(response, {
      "deep: full page returned (20 rows)": (r) => r.json("data").length === 20,
    });
  }
}

// --- Task 4.3: evidence export -------------------------------------
// k6 calls handleSummary ONCE at the end of the run. lib/summary.js
// saves the full metrics to perf/results/ and prints a compact report
// in place of the default summary. The variant is part of the file
// name so three runs of this script produce three distinct artifacts.
export function handleSummary(data) {
  return saveSummary(data, `load-pagination-${VARIANT}`);
}
