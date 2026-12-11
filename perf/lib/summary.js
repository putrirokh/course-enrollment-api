// Task 4.3 - the evidence writer: every run now saves its own numbers.
//
// Until this module, every RESULTS.md row was copied off the terminal
// by hand - a process with two failure modes: mistyped digits, and no
// record at all once the terminal scrollback is gone. handleSummary is
// k6's official hook for this: export a function with exactly that
// name, and k6 calls it ONCE at the end of the run with the complete
// metrics object. Whatever the function RETURNS defines the output:
// a key ending in .json becomes a file (written relative to where k6
// runs), and the special key "stdout" is printed to the terminal.
//
// Exporting handleSummary REPLACES k6's default end-of-run summary -
// so this module also prints a compact text report of exactly the
// numbers RESULTS.md records, instead of k6's full default dump.
//
// A script opts in with three lines:
//   import { saveSummary } from "../lib/summary.js";
//   export function handleSummary(data) {
//     return saveSummary(data, "load-enroll-flow");
//   }
//
// Files land in perf/results/ - gitignored on purpose: raw run
// outputs do not belong in version control. The distilled numbers
// belong in RESULTS.md; the evidence stays local, one JSON per run,
// named and timestamped so perf/compare.js can pair them up later.

function fmt(value) {
  return typeof value === "number" ? value.toFixed(2) : String(value);
}

// GOTCHA, learned on this module's very first run: handleSummary nests
// each metric's numbers under a .values sub-object - unlike the
// --summary-export file of task 4.1, which flattens them onto the
// metric itself. Same data, two shapes. v1 of this report printed
// "undefined" for every metric because it read m.http_reqs.count where
// k6 keeps m.http_reqs.values.count.
function vals(metric) {
  return (metric && metric.values) || {};
}

// One line per metric RESULTS.md records, plus a per-endpoint block
// for the tagged scenarios (task 4.1).
function textReport(name, data) {
  const m = data.metrics || {};
  const lines = [`=== ${name} - evidence saved to perf/results/ ===`];
  const reqs = vals(m.http_reqs);
  if (reqs.count !== undefined) {
    lines.push(`requests: ${reqs.count} at ${fmt(reqs.rate)}/s`);
  }
  const d = vals(m.http_req_duration);
  if (d.avg !== undefined) {
    lines.push(
      `duration: avg ${fmt(d.avg)}ms  med ${fmt(d.med)}ms  p95 ${fmt(d["p(95)"])}ms  max ${fmt(d.max)}ms`,
    );
  }
  const failed = vals(m.http_req_failed);
  if (failed.rate !== undefined) {
    lines.push(`failed: ${fmt(failed.rate * 100)}%`);
  }
  const checks = vals(m.checks);
  if (checks.rate !== undefined) {
    lines.push(`checks: ${fmt(checks.rate * 100)}%`);
  }
  const iters = vals(m.iterations);
  if (iters.count !== undefined) {
    lines.push(`iterations: ${iters.count} at ${fmt(iters.rate)}/s`);
  }
  Object.keys(m).forEach(function (key) {
    if (key.indexOf("http_req_duration{endpoint:") !== 0) {
      return;
    }
    const t = vals(m[key]);
    if (t.avg !== undefined) {
      lines.push(`  ${key}: avg ${fmt(t.avg)}ms  p95 ${fmt(t["p(95)"])}ms`);
    }
  });
  return lines.join("\n") + "\n";
}

export function saveSummary(data, name) {
  // Windows filenames cannot contain colons; ISO timestamps have two.
  // 2026-12-11T21:30:00.123Z becomes 2026-12-11T213000-123Z - still
  // sorts correctly as a plain string, which perf/compare.js relies on.
  const stamp = new Date().toISOString().replace(/:/g, "").replace(/\./g, "-");
  const path = `perf/results/${name}-${stamp}.json`;
  const files = {};
  files[path] = JSON.stringify(data, null, 2);
  files.stdout = textReport(name, data);
  return files;
}
