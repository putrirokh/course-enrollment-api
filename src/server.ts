// Entry point: builds the app and starts listening on a port.
// All of the app's actual behaviour lives in src/app.ts.

import { app } from "./app";
import { getDb } from "./data/db";
import { seed } from "./data/seed";

const PORT = Number(process.env.PORT ?? 3000);

// Open the SQLite database and create its tables if they are
// missing. Calling this explicitly at startup means a broken
// database configuration fails FAST with a clear error, before the
// server accepts even a single request.
getDb();

// Fill the store with development data. Note: this runs ONLY when
// the real server starts - automated tests import app.ts directly
// and manage their own data, which keeps tests deterministic.
seed();

app.listen(PORT, () => {
  console.log(`Course Enrollment API listening on http://localhost:${PORT}`);
});
