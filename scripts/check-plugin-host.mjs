import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { resolve, relative } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const root = resolve(import.meta.dirname, "..");
const temporary = mkdtempSync("/tmp/aq-plugin-host-check-");
function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  assert.equal(result.status, 0, `${command} failed`);
}
function files(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true }).filter(file => file.isFile())
    .map(file => relative(directory, resolve(file.parentPath, file.name))).sort();
}
try {
  run(process.execPath, [`${root}/scripts/plugin-host-types.mjs`, `${temporary}/generated`]);
  const expected = `${root}/packages/plugin-host`;
  const expectedFiles = files(expected).filter(file => file !== "README.md");
  assert.deepEqual(files(`${temporary}/generated`), expectedFiles);
  for (const file of expectedFiles) {
    assert.equal(readFileSync(`${expected}/${file}`, "utf8"), readFileSync(`${temporary}/generated/${file}`, "utf8"), `${file} reproducibility`);
    assert.ok(file === "package.json" || file.endsWith(".d.ts"), `Runtime file ${file}`);
  }
  cpSync(`${root}/samples/plugin-host`, `${temporary}/sample`, { recursive: true });
  const modules = `${temporary}/sample/node_modules`;
  mkdirSync(`${modules}/@aq`, { recursive: true });
  mkdirSync(`${modules}/@types`, { recursive: true });
  cpSync(`${temporary}/generated`, `${modules}/@aq/plugin-host`, { recursive: true });
  for (const name of ["@types/react", "lucide-react"]) symlinkSync(realpathSync(`${root}/node_modules/${name}`), `${modules}/${name}`);
  run(`${root}/node_modules/.bin/tsc`, ["-p", `${temporary}/sample/tsconfig.json`]);
  console.log("Reproducible declarations only; isolated author sample typecheck passed (no source aliases, no runtime React dependency).");
} finally { rmSync(temporary, { recursive: true, force: true }); }
