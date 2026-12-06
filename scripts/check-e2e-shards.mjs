// Gate for the required "Browser checks (Playwright + axe)" check.
//
// The browser suite runs as `playwright test --shard=i/N` jobs. Each shard
// uploads `e2e-shard-<i>/expected.json` (the full `--list` JSON report of this
// commit) and `e2e-shard-<i>/results.json` (its JSON run report). This script
// passes only when the shard job result was "success", every shard 1..N
// reported, and the shards together ran every listed test exactly once with
// no failure, interruption or unexplained skip. A cancelled, failed or missing
// shard therefore cannot turn the required check green.
//
// Usage: node scripts/check-e2e-shards.mjs --dir <artifacts> --shards <N> --needs-result <result>
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, "");
    if (!["dir", "shards", "needs-result"].includes(key) || argv[i + 1] === undefined) {
      throw new Error(`Unexpected argument ${argv[i]}; usage: --dir <artifacts> --shards <N> --needs-result <result>`);
    }
    args[key] = argv[i + 1];
  }
  for (const key of ["dir", "shards", "needs-result"]) if (args[key] === undefined) throw new Error(`Missing --${key}`);
  const shards = Number(args.shards);
  if (!Number.isInteger(shards) || shards < 1) throw new Error(`--shards must be a positive integer, got ${args.shards}`);
  return { dir: args.dir, shards, needsResult: args["needs-result"] };
}

// Flatten a Playwright JSON report into one entry per (spec, project).
function collectTests(report) {
  const tests = [];
  const visit = (suite, titles) => {
    const path = suite.title && suite.title !== suite.file ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        tests.push({
          key: `${test.projectId}|${spec.id}`,
          name: `[${test.projectName}] ${spec.file}:${spec.line} › ${[...path, spec.title].join(" › ")}`,
          expectedStatus: test.expectedStatus,
          status: test.status,
          runs: (test.results ?? []).length,
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child, path);
  };
  for (const suite of report.suites ?? []) visit(suite, []);
  return tests;
}

function readReport(file, problems, label) {
  if (!existsSync(file)) { problems.push(`${label}: missing ${file}`); return null; }
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (error) { problems.push(`${label}: unreadable ${file}: ${error.message}`); return null; }
}

export function checkShards({ dir, shards, needsResult }) {
  const problems = [];
  const rows = [];
  if (needsResult !== "success") problems.push(`browser shard jobs finished with result "${needsResult}", not "success"`);

  let expected = null;
  const seen = new Map();
  for (let shard = 1; shard <= shards; shard += 1) {
    const label = `shard ${shard}/${shards}`;
    const shardDir = join(dir, `e2e-shard-${shard}`);
    const listing = readReport(join(shardDir, "expected.json"), problems, label);
    const results = readReport(join(shardDir, "results.json"), problems, label);
    if (listing) {
      const listed = collectTests(listing);
      const keys = listed.map((test) => test.key).sort();
      if (keys.length === 0) problems.push(`${label}: test listing is empty`);
      if (expected === null) expected = { keys, names: new Map(listed.map((test) => [test.key, test.name])) };
      else if (keys.join("\n") !== expected.keys.join("\n")) problems.push(`${label}: test listing differs from shard 1 (${keys.length} vs ${expected.keys.length} tests)`);
    }
    if (!results) { rows.push({ shard: label, total: 0, passed: 0, skipped: 0, failed: 0, seconds: 0, ok: false }); continue; }

    const reported = results.config?.shard;
    if (reported?.current !== shard || reported?.total !== shards) {
      problems.push(`${label}: report was produced by shard ${JSON.stringify(reported ?? null)}`);
    }
    for (const error of results.errors ?? []) problems.push(`${label}: ${String(error.message ?? JSON.stringify(error)).split("\n")[0]}`);
    let passed = 0, skipped = 0, failed = 0;
    for (const test of collectTests(results)) {
      if (seen.has(test.key)) problems.push(`${label}: ${test.name} also ran in ${seen.get(test.key)}`);
      seen.set(test.key, label);
      if (test.runs === 0) { failed += 1; problems.push(`${label}: did not run ${test.name}`); }
      else if (test.status === "expected") passed += 1;
      else if (test.status === "skipped" && test.expectedStatus === "skipped") skipped += 1;
      else { failed += 1; problems.push(`${label}: ${test.status} ${test.name}`); }
    }
    const total = passed + skipped + failed;
    if (total === 0) problems.push(`${label}: ran no tests`);
    rows.push({ shard: label, total, passed, skipped, failed, seconds: Math.round((results.stats?.duration ?? 0) / 1000), ok: failed === 0 && total > 0 });
  }

  if (expected) {
    const missing = expected.keys.filter((key) => !seen.has(key));
    for (const key of missing.slice(0, 20)) problems.push(`no shard ran ${expected.names.get(key)}`);
    if (missing.length > 20) problems.push(`... and ${missing.length - 20} more listed tests ran in no shard`);
    for (const key of seen.keys()) if (!expected.names.has(key)) problems.push(`a shard ran a test missing from the listing (${key})`);
  } else {
    problems.push("no shard uploaded a test listing");
  }
  return { ok: problems.length === 0, problems, rows, expectedTotal: expected?.keys.length ?? 0, ranTotal: seen.size };
}

function summary({ ok, problems, rows, expectedTotal, ranTotal }) {
  const lines = [
    `### Browser checks: ${ok ? "passed" : "FAILED"}`,
    "",
    `${ranTotal} of ${expectedTotal} listed tests reported.`,
    "",
    `Reported Playwright time: ${(rows.reduce((seconds, row) => seconds + row.seconds, 0) / 60).toFixed(2)} runner-minutes (excludes job setup, artifact transfer and this gate).`,
    "",
    "| Shard | Tests | Passed | Skipped | Failed | Playwright seconds |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...rows.map((row) => `| ${row.ok ? "" : "❌ "}${row.shard} | ${row.total} | ${row.passed} | ${row.skipped} | ${row.failed} | ${row.seconds} |`),
  ];
  if (problems.length) lines.push("", "Problems:", ...problems.map((problem) => `- ${problem}`));
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outcome = checkShards(parseArgs(process.argv.slice(2)));
  const text = summary(outcome);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  process.exit(outcome.ok ? 0 : 1);
}
