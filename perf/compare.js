"use strict";

// Task 4.3 - turn two saved runs into a verdict.
//
//   node perf/compare.js <before.json> <after.json>
//
// Reads the JSON evidence k6's handleSummary wrote (perf/lib/summary.js)
// and prints the numbers side by side plus the ratios that answer the
// question the pair of runs was built to ask - fresh vs grown, before
// vs after an API change. A latency ratio above 1x with a throughput
// ratio below 1x means the second run did the same work more slowly:
// that is the growth-curve signature, and this tool surfaces it in one
// glance instead of an eyeball comparison of two terminal dumps.
//
// Plain Node, not k6: this tool only reads files, it sends no requests.
//
// Note the shape: handleSummary nests each metric's numbers under
// .values (unlike the --summary-export file, which flattens them onto
// the metric - see the gotcha note in lib/summary.js).

const fs = require("fs");

function load(path) {
  return JSON.parse(fs.readFileSync(path, "utf8"));
}

function vals(metric) {
  return (metric && metric.values) || {};
}

function ratio(after, before) {
  if (typeof before !== "number" || typeof after !== "number" || before === 0) {
    return "n/a";
  }
  return (after / before).toFixed(2) + "x";
}

function main() {
  const beforePath = process.argv[2];
  const afterPath = process.argv[3];
  if (!beforePath || !afterPath) {
    console.log("usage: node perf/compare.js <before.json> <after.json>");
    process.exit(1);
  }

  const before = load(beforePath).metrics;
  const after = load(afterPath).metrics;

  console.log("before: " + beforePath);
  console.log("after:  " + afterPath);
  console.log("");
  console.log("metric             before      after    after/before");
  console.log("----------------  ----------  ----------  ------------");

  function line(label, a, b) {
    const cell = function (v) {
      return typeof v === "number" ? v.toFixed(2) : String(v);
    };
    console.log(
      label.padEnd(18) +
        cell(a).padStart(10) +
        "  " +
        cell(b).padStart(10) +
        "  " +
        ratio(b, a).padStart(12),
    );
  }

  const reqs = vals(before.http_reqs);
  const reqsB = vals(after.http_reqs);
  const iters = vals(before.iterations);
  const itersB = vals(after.iterations);
  const dur = vals(before.http_req_duration);
  const durB = vals(after.http_req_duration);

  line("requests", reqs.count, reqsB.count);
  line("throughput rps", reqs.rate, reqsB.rate);
  line("iterations", iters.count, itersB.count);
  line("duration avg ms", dur.avg, durB.avg);
  line("duration med ms", dur.med, durB.med);
  line("duration p95 ms", dur["p(95)"], durB["p(95)"]);
  line("duration max ms", dur.max, durB.max);
  line(
    "failed %",
    vals(before.http_req_failed).rate * 100,
    vals(after.http_req_failed).rate * 100,
  );
  line(
    "checks %",
    vals(before.checks).rate * 100,
    vals(after.checks).rate * 100,
  );
}

main();
