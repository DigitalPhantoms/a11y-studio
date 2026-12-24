#!/usr/bin/env node
/**
 * Mutation testing with StrykerJS (stryker.config.mjs, groups.mjs).
 *
 *   npm run test:mutation                        every group, then record the results
 *   npm run test:mutation -- <group> [<group>]   only these groups; records nothing
 *
 * The groups run side by side, two workers each. A full run writes the summary
 * the reports are generated from to docs/reports/mutation/results.json and
 * regenerates them. The detailed reports, with every mutant, are
 * reports/mutation/<group>.html (not committed).
 *
 * Exits 1 if a group fails to run or the score is below THRESHOLD.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GROUPS } from "./groups.mjs";

/** Lowest score, in percent, that passes. Raise it as the tests improve; don't lower it to make a change pass. */
const THRESHOLD = 60;

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const strykerPackage = require.resolve("@stryker-mutator/core/package.json");
const strykerBin = join(dirname(strykerPackage), "bin/stryker.js");

const only = process.argv.slice(2);
const unknown = only.filter((name) => !Object.hasOwn(GROUPS, name));
if (unknown.length) {
  console.error(`Unknown group: ${unknown.join(", ")}. Groups: ${Object.keys(GROUPS).join(", ")}.`);
  process.exit(1);
}
const names = only.length ? only : Object.keys(GROUPS);

function runGroup(name) {
  const report = join(root, `reports/mutation/${name}.json`);
  rmSync(report, { force: true }); // Never read an earlier run's report.
  const started = Date.now();
  return new Promise((resolve) => {
    let output = "";
    const child = spawn(process.execPath, [strykerBin, "run"], { cwd: root, env: { ...process.env, MUTATION_GROUP: name } });
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (status) => {
      if (status !== 0) {
        console.error(`${name}: Stryker failed (exit ${status}).\n${output}`);
        return resolve(null);
      }
      console.log(`${name}: done in ${Math.round((Date.now() - started) / 1000)}s`);
      resolve(JSON.parse(readFileSync(report, "utf8")));
    });
  });
}

const count = (mutants) => {
  const of = (...statuses) => mutants.filter((mutant) => statuses.includes(mutant.status)).length;
  return {
    killed: of("Killed"),
    timeout: of("Timeout"),
    survived: of("Survived"),
    noCoverage: of("NoCoverage"),
    errors: of("CompileError", "RuntimeError"),
    ignored: of("Ignored"),
  };
};

const reports = await Promise.all(names.map(runGroup));
if (reports.includes(null)) process.exit(1);

const byFile = reports.flatMap((report) => Object.entries(report.files));
const files = byFile
  .map(([file, { mutants }]) => ({ file: file.replaceAll("\\", "/"), ...count(mutants) }))
  .sort((a, b) => (a.file < b.file ? -1 : 1));

// Mutants in constants need the module reloaded. If a tool update breaks that,
// they all survive and the score means nothing.
const constants = count(byFile.flatMap(([, { mutants }]) => mutants.filter((mutant) => mutant.static)));
if (constants.survived >= 5 && constants.killed + constants.timeout < constants.survived / 4) {
  console.error(`Only ${constants.killed} mutants in constants were caught and ${constants.survived} survived: Stryker is probably not switching them on. Nothing recorded.`);
  process.exit(1);
}

const sum = (key) => files.reduce((total, file) => total + file[key], 0);
const detected = sum("killed") + sum("timeout");
const score = (100 * detected) / (detected + sum("survived") + sum("noCoverage"));
console.table(files);
console.log(`Mutation score: ${score.toFixed(1)}%. Details: reports/mutation/<group>.html`);
if (only.length) process.exit(0);

const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout.trim();
const results = {
  testedAt: new Date().toISOString(),
  commit: git("rev-parse", "--short", "HEAD"),
  // Whether the tested code had changes that commit doesn't have.
  uncommittedChanges: git("status", "--porcelain", "--", "app", "server", "tests") !== "",
  stryker: require(strykerPackage).version,
  threshold: THRESHOLD,
  files,
};
mkdirSync(join(root, "docs/reports/mutation"), { recursive: true });
writeFileSync(join(root, "docs/reports/mutation/results.json"), `${JSON.stringify(results, null, 2)}\n`);
const docs = spawnSync(process.execPath, [join(root, "scripts/docs/generate.mjs")], { cwd: root, stdio: "inherit" }).status;
if (score < THRESHOLD) console.error(`The score is below the ${THRESHOLD}% threshold.`);
process.exit(docs || score < THRESHOLD ? 1 : 0);
