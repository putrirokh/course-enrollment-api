# Resets the performance-testing database.
#
# Performance runs use their OWN database file (perf.sqlite3) instead of
# the real dev database (courses-api.sqlite3). A dedicated file means:
#   - every k6 run starts from the same clean slate, so numbers from
#     different runs are comparable (the API only seeds an EMPTY
#     database, so leftover rows from yesterday would change today's
#     results);
#   - load tests can create thousands of rows without polluting the
#     data you use for manual testing and demos.
#
# THE PERF-SESSION ROUTINE (the whole story):
#   1. STOP the dev server if it is running (Ctrl+C). Windows locks a
#      file that a process has open, so the delete below only works
#      while the server is NOT holding perf.sqlite3 open.
#   2. Point the server at the perf database and start it from the
#      project root:
#        $env:DB_PATH = "perf.sqlite3"
#        npm run dev
#   3. Run your k6 tests against http://localhost:3000.
#   4. When finished: stop the server, then run this script again so
#      the next session starts clean:
#        .\perf\reset-db.ps1
#
# Safety: this script deletes EXACTLY ONE file - perf.sqlite3 in the
# project root. Your real database (courses-api.sqlite3) is never
# touched. A missing file is no problem: the next server start creates
# an empty database and re-runs the seed (see src/data/seed.ts).
#
# Git note: perf.sqlite3 never appears in git status - the root
# .gitignore's "*.sqlite3*" pattern already covers it (and the -journal
# / -wal side files SQLite creates while writing).

$ErrorActionPreference = "Stop"

# perf/ lives one level below the project root, so the root is this
# script's own folder's parent. Resolving it this way means the script
# works no matter which folder you invoke it from.
$repoRoot = Split-Path -Parent $PSScriptRoot
$perfDb = Join-Path $repoRoot "perf.sqlite3"

if (Test-Path $perfDb) {
    Remove-Item $perfDb -Force
    Write-Host "Deleted $perfDb - next server start gets a fresh, seeded database."
} else {
    Write-Host "No perf.sqlite3 found - database is already clean."
}
