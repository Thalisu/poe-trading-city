import { takeCoverage } from "node:v8";
import { afterAll } from "vitest";

// Vitest ends its workers without the clean exit on which Node writes NODE_V8_COVERAGE, so c8 never saw the code a
// test runs in-process (the gates driven by runGateCli included); writing it at the end of each file keeps it counted.
afterAll(() => {
  if (process.env.NODE_V8_COVERAGE) takeCoverage();
});
