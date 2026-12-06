// node --test scripts/check-e2e-shards.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { checkShards } from "./check-e2e-shards.mjs";

const script = new URL("./check-e2e-shards.mjs", import.meta.url).pathname;
const SPECS = ["a", "b", "c", "d"].map((name, index) => ({ id: `spec-${name}`, file: `${name}.spec.ts`, line: index + 1, title: `test ${name}` }));

// Playwright JSON report shape: suites (one per file) → specs → tests (one per project).
function report(specs, { shard = null, errors = [] } = {}) {
  return {
    config: { shard },
    errors,
    suites: specs.map((spec) => ({
      title: spec.file, file: spec.file, line: 0, column: 0, suites: [],
      specs: [{
        id: spec.id, title: spec.title, file: spec.file, line: spec.line, column: 3,
        tests: [{
          projectId: "chromium", projectName: "chromium",
          expectedStatus: spec.expectedStatus ?? "passed",
          status: spec.status ?? "expected",
          results: Array.from({ length: spec.runs ?? 1 }, () => ({ status: "passed" })),
        }],
      }],
    })),
    stats: { duration: 1000 },
  };
}
const listing = () => report(SPECS.map((spec) => ({ ...spec, status: "skipped", runs: 0 })));

function artifacts(shards) {
  const dir = mkdtempSync(join(tmpdir(), "e2e-shards-"));
  shards.forEach((shard, index) => {
    if (!shard) return;
    const shardDir = join(dir, `e2e-shard-${index + 1}`);
    mkdirSync(shardDir);
    if (shard.expected !== null) writeFileSync(join(shardDir, "expected.json"), JSON.stringify(shard.expected ?? listing()));
    if (shard.results !== null) writeFileSync(join(shardDir, "results.json"), typeof shard.results === "string" ? shard.results : JSON.stringify(shard.results));
  });
  return dir;
}
const passingShards = () => [
  { results: report(SPECS.slice(0, 2), { shard: { current: 1, total: 2 } }) },
  { results: report(SPECS.slice(2), { shard: { current: 2, total: 2 } }) },
];
const run = (shards, needsResult = "success") => checkShards({ dir: artifacts(shards), shards: 2, needsResult });

test("passes when every shard ran its part and the parts cover the listing", () => {
  const outcome = run(passingShards());
  assert.deepEqual(outcome.problems, []);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.ranTotal, 4);
});

test("an intentionally skipped test is accepted", () => {
  const shards = passingShards();
  shards[1].results = report([SPECS[2], { ...SPECS[3], status: "skipped", expectedStatus: "skipped" }], { shard: { current: 2, total: 2 } });
  assert.equal(run(shards).ok, true);
});

for (const needsResult of ["failure", "cancelled", "skipped", ""]) {
  test(`fails when the shard jobs finished as "${needsResult}" even with complete reports`, () => {
    const outcome = run(passingShards(), needsResult);
    assert.equal(outcome.ok, false);
    assert.match(outcome.problems.join("\n"), /shard jobs finished/);
  });
}

test("fails when a shard uploaded nothing", () => {
  const outcome = run([passingShards()[0], undefined]);
  assert.equal(outcome.ok, false);
  assert.match(outcome.problems.join("\n"), /shard 2\/2: missing .*results\.json/);
  assert.match(outcome.problems.join("\n"), /no shard ran .*c\.spec\.ts/);
});

test("fails when a shard is missing its results or its listing", () => {
  const noResults = passingShards(); noResults[1].results = null;
  assert.equal(run(noResults).ok, false);
  const noListing = passingShards(); noListing[0].expected = null;
  assert.match(run(noListing).problems.join("\n"), /shard 1\/2: missing .*expected\.json/);
});

test("fails on an unreadable report", () => {
  const shards = passingShards(); shards[0].results = "{truncated";
  assert.match(run(shards).problems.join("\n"), /unreadable/);
});

test("fails when a failed or flaky test is reported", () => {
  for (const status of ["unexpected", "flaky"]) {
    const shards = passingShards();
    shards[0].results = report([SPECS[0], { ...SPECS[1], status }], { shard: { current: 1, total: 2 } });
    const outcome = run(shards);
    assert.equal(outcome.ok, false);
    assert.match(outcome.problems.join("\n"), new RegExp(`${status} \\[chromium\\] b\\.spec\\.ts`));
  }
});

test("fails when a listed test did not run (interrupted or max-failures)", () => {
  const shards = passingShards();
  shards[0].results = report([SPECS[0], { ...SPECS[1], status: "skipped", runs: 0 }], { shard: { current: 1, total: 2 } });
  assert.match(run(shards).problems.join("\n"), /did not run \[chromium\] b\.spec\.ts/);
});

test("fails when a listed test is absent from every shard", () => {
  const shards = passingShards();
  shards[1].results = report([SPECS[2]], { shard: { current: 2, total: 2 } });
  assert.match(run(shards).problems.join("\n"), /no shard ran \[chromium\] d\.spec\.ts/);
});

test("fails when an empty shard ran nothing", () => {
  const shards = passingShards();
  shards[1].results = report([], { shard: { current: 2, total: 2 } });
  assert.equal(run(shards).ok, false);
});

test("fails when two artifacts come from the same shard", () => {
  const shards = passingShards();
  shards[1].results = shards[0].results;
  const problems = run(shards).problems.join("\n");
  assert.match(problems, /shard 2\/2: report was produced by shard \{"current":1,"total":2\}/);
  assert.match(problems, /also ran in shard 1\/2/);
});

test("fails when a run-level error was reported (for example the web server did not start)", () => {
  const shards = passingShards();
  shards[0].results = report(SPECS.slice(0, 2), { shard: { current: 1, total: 2 }, errors: [{ message: "Error: Timed out waiting 60000ms from config.webServer." }] });
  assert.match(run(shards).problems.join("\n"), /webServer/);
});

test("fails when shards disagree on the listing", () => {
  const shards = passingShards();
  shards[1].expected = report(SPECS.slice(0, 3).map((spec) => ({ ...spec, status: "skipped", runs: 0 })));
  assert.match(run(shards).problems.join("\n"), /test listing differs/);
});

test("CLI exits non-zero, and zero only for a complete green set", () => {
  const green = spawnSync(process.execPath, [script, "--dir", artifacts(passingShards()), "--shards", "2", "--needs-result", "success"], { encoding: "utf8" });
  assert.equal(green.status, 0, green.stdout + green.stderr);
  assert.match(green.stdout, /4 of 4 listed tests reported/);
  assert.match(green.stdout, /0\.03 runner-minutes \(excludes job setup, artifact transfer and this gate\)/);
  const missing = spawnSync(process.execPath, [script, "--dir", artifacts([passingShards()[0]]), "--shards", "2", "--needs-result", "success"], { encoding: "utf8" });
  assert.equal(missing.status, 1);
  const badArgs = spawnSync(process.execPath, [script, "--dir", artifacts(passingShards())], { encoding: "utf8" });
  assert.notEqual(badArgs.status, 0);
});
