// Emit declarations with the pinned compiler, then retain only their local dependency graph.
import { mkdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { spawnSync } from "node:child_process";
const root = resolve(import.meta.dirname, "..");
const output = resolve(process.argv[2] ?? `${root}/packages/plugin-host`);
const temporary = mkdtempSync("/tmp/aq-plugin-host-");
const outDir = `${temporary}/emit`;
const config = `${temporary}/tsconfig.json`;
writeFileSync(config, JSON.stringify({
  extends: `${root}/tsconfig.app.json`,
  compilerOptions: { types: [], noEmit: false, declaration: true, emitDeclarationOnly: true,
    rootDir: root, outDir, tsBuildInfoFile: `${temporary}/build.tsbuildinfo` },
  files: [`${root}/src/plugins/hostApi.ts`, `${root}/src/vite-env.d.ts`], include: [], exclude: [],
}));
const result = spawnSync(`${root}/node_modules/.bin/tsc`, ["-p", config], { stdio: "inherit" });
if (result.status !== 0) { rmSync(temporary, { recursive: true, force: true }); process.exit(result.status ?? 1); }
rmSync(`${output}/types`, { recursive: true, force: true });
const copied = new Set();
function copy(file) {
  if (copied.has(file)) return;
  copied.add(file);
  let text = readFileSync(file, "utf8");
  // CSS/runtime side-effect imports are irrelevant to this types-only package.
  text = text.replace(/^import\s+["'][^"']+["'];?\s*$/gm, "");
  for (const match of text.matchAll(/(?:from\s*|import\()["'](\.[^"']+)["']/g)) {
    copy(resolve(dirname(file), `${match[1]}.d.ts`));
  }
  const target = `${output}/types/${relative(outDir, file)}`;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}
copy(`${outDir}/src/plugins/hostApi.d.ts`);
mkdirSync(output, { recursive: true });
writeFileSync(`${output}/package.json`, JSON.stringify({
  name: "@aq/plugin-host", version: "1.0.0", private: true,
  types: "./types/src/plugins/hostApi.d.ts", files: ["types"],
  peerDependencies: { "@types/react": "^19.0.0", "lucide-react": ">=1.59.0 <2" },
}, null, 2) + "\n");
console.log(`Generated @aq/plugin-host (${copied.size} declaration files; no runtime)`);

rmSync(temporary, { recursive: true, force: true });
