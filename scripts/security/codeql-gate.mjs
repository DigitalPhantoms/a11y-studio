#!/usr/bin/env node
/**
 * Reads CodeQL's SARIF output (the Security workflow's codeql job) and exits 1
 * when a result's rule has a security severity of 7.0 or more (high or
 * critical, as GitHub code scanning rates them). Lists every result either way.
 *
 *   node scripts/security/codeql-gate.mjs <folder with .sarif files>
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "codeql-results";
const files = readdirSync(dir).filter((name) => name.endsWith(".sarif"));
if (!files.length) {
  console.error(`No SARIF files in ${dir}: CodeQL produced no results file.`);
  process.exit(1);
}

let blocking = 0;
let total = 0;
for (const file of files) {
  const sarif = JSON.parse(readFileSync(join(dir, file), "utf8"));
  for (const run of sarif.runs ?? []) {
    const rules = new Map();
    for (const rule of [...(run.tool?.driver?.rules ?? []), ...(run.tool?.extensions ?? []).flatMap((ext) => ext.rules ?? [])]) {
      rules.set(rule.id, rule);
    }
    for (const result of run.results ?? []) {
      total += 1;
      const rule = rules.get(result.ruleId) ?? {};
      const severity = Number(rule.properties?.["security-severity"] ?? 0);
      const location = result.locations?.[0]?.physicalLocation;
      const where = location ? `${location.artifactLocation?.uri}:${location.region?.startLine ?? "?"}` : "unknown";
      const high = severity >= 7;
      if (high) blocking += 1;
      console.log(`${high ? "HIGH" : "note"} ${result.ruleId} (security severity ${severity || "n/a"}) ${where}: ${result.message?.text ?? ""}`);
    }
  }
}
console.log(`CodeQL: ${total} result(s), ${blocking} high or critical.`);
process.exit(blocking ? 1 : 0);
