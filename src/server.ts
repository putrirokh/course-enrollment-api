// Entry point of the API.
//
// Right now this is a stub whose only job is to prove the toolchain
// works end to end: TypeScript compiles, tsx runs it directly, and
// `npm run build` produces runnable JavaScript in dist/.
//
// In Stage 3 this file becomes the real thing: it will import the
// Express app from src/app.ts and start listening on a port.

import { seed } from "./data/seed";

// Fill the store with a little development data.
seed();

console.log("Course Enrollment API - server stub running");
