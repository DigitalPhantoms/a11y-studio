#!/usr/bin/env node
/**
 * Prints "true" when a scan has a finding that is neither in the committed
 * results nor decided in triage.json, otherwise "false".
 *
 * The Security workflow asks this after a push to main. Every scan has a new
 * date and commit, so recording each one would open a report pull request
 * whose own merge starts the next scan, without end. The weekly scan records
 * its results every time.
 *
 *   node scripts/security/has-new-findings.mjs <results.json of the new scan>
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const committed = (name) => read(fileURLToPath(new URL(`../../docs/reports/security/${name}`, import.meta.url)));
// Severity is part of the identity, so a known finding that got worse counts.
const identities = (results) => results.tools.flatMap((tool) => tool.findings).map((f) => ({ key: f.key, id: `${f.severity} ${f.key}` }));

const known = new Set(identities(committed("results.json")).map((f) => f.id));
const knownKeys = new Set([...known].map((id) => id.slice(id.indexOf(" ") + 1)));
const { findings: triage } = committed("triage.json");
const fresh = identities(read(process.argv[2])).filter((f) => !known.has(f.id) && (knownKeys.has(f.key) || !triage[f.key]));

for (const { id } of fresh) console.error(`New finding: ${id}`);
console.log(fresh.length > 0);
