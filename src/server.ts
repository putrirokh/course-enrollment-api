// Entry point: builds the app and starts listening on a port.
// All of the app's actual behaviour lives in src/app.ts.

import { app } from "./app";
import { seed } from "./data/seed";

const PORT = Number(process.env.PORT ?? 3000);

// Fill the store with development data. Note: this runs ONLY when
// the real server starts - automated tests import app.ts directly
// and manage their own data, which keeps tests deterministic.
seed();

app.listen(PORT, () => {
  console.log(`Course Enrollment API listening on http://localhost:${PORT}`);
});
