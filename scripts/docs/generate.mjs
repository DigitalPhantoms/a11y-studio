#!/usr/bin/env node
/**
 * Keeps the facts in the reports in step with the code.
 *
 *   npm run docs:update   rewrite every generated block
 *   npm run docs:check    exit 1 if any generated block is out of date (CI)
 *
 * A generated block is everything between
 *
 *   <!-- generated:NAME -->
 *   <!-- /generated:NAME -->
 *
 * in README.md or a file in docs/. NAME picks a generator below. Text outside
 * the markers is written by people and never touched. Each generator reads
 * its facts from the source of truth (package.json and the lockfiles, the
 * app's routes, docs/api/openapi.yaml, next.config.ts, the CI workflows, the
 * config readers, the scan and mutation test results), so a change to the code that changes a
 * fact fails `docs:check` until the reports are regenerated.
 *
 * The output depends only on the files in the repository, never on the
 * clock or the machine, so running it twice gives the same result.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const check = process.argv.includes("--check");

// Working trees may use CRLF (core.autocrlf); every generator sees LF.
const readRaw = (path) => readFileSync(join(root, path), "utf8");
const read = (path) => readRaw(path).replace(/\r\n/g, "\n");
const readJson = (path, fallback) => {
  try {
    return JSON.parse(read(path));
  } catch (error) {
    if (fallback !== undefined) return fallback;
    throw error;
  }
};
const posix = (path) => path.split(sep).join("/");
// Backslashes first, so an escaped pipe can't be undone by a trailing backslash.
const cell = (value) => String(value ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

function table(headers, rows) {
  if (!rows.length) return "_None._";
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
  ].join("\n");
}

function walk(dir, filter, found = []) {
  const full = join(root, dir);
  if (!existsSync(full)) return found;
  for (const name of readdirSync(full).sort()) {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) walk(path, filter, found);
    else if (filter(path)) found.push(posix(path));
  }
  return found;
}

const sizeOf = (bytes) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;

// ------------------------------------------------------------ facts

function lockVersions(lockPath) {
  const lock = readJson(lockPath);
  return (name) => lock.packages?.[`node_modules/${name}`] ?? {};
}

function dependencyRows(pkgPath, lockPath, field) {
  const pkg = readJson(pkgPath);
  const locked = lockVersions(lockPath);
  return Object.entries(pkg[field] ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, range]) => {
      const entry = locked(name);
      return [`\`${name}\``, `\`${range}\``, entry.version ?? "not installed", entry.license ?? "see package"];
    });
}

function routes() {
  return walk("app", (path) => /[\\/]page\.tsx$/.test(path)).map((file) => {
    const source = read(file);
    const route =
      "/" +
      posix(relative("app", file))
        .replace(/(^|\/)page\.tsx$/, "")
        .replace(/\[(\w+)\]/g, ":$1");
    const meta = /export const metadata[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
    const title = /title:\s*"([^"]+)"/.exec(meta)?.[1] ?? (route === "/" ? "Home" : "");
    const description = /description:\s*\n?\s*"([^"]+)"/.exec(meta)?.[1] ?? "";
    return { route: route === "/" ? "/" : route.replace(/\/$/, ""), file, title, description };
  });
}

const SYNC_ONLY = new Set(["/admin", "/shared", "/invite", "/auth/callback"]);

function openApi() {
  const lines = read("docs/api/openapi.yaml").split(/\r?\n/);
  const version = /^\s+version:\s*"?([^"\s]+)"?/.exec(lines.find((line) => /^\s+version:/.test(line)) ?? "")?.[1];
  const operations = [];
  let path = null;
  let inPaths = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^paths:/.test(line)) inPaths = true;
    else if (/^\S/.test(line)) inPaths = false;
    if (!inPaths) continue;
    const pathMatch = /^ {2}(\/\S*):\s*$/.exec(line);
    if (pathMatch) path = pathMatch[1];
    const methodMatch = /^ {4}(get|put|post|patch|delete):\s*$/.exec(line);
    if (path && methodMatch) {
      const op = { method: methodMatch[1].toUpperCase(), path, summary: "", tag: "", auth: true };
      for (let j = i + 1; j < lines.length && !/^ {0,4}\S/.test(lines[j]); j++) {
        const summary = /^ {6}summary:\s*(.+)$/.exec(lines[j]);
        if (summary) op.summary = summary[1];
        const tags = /^ {6}tags:\s*\[([^\]]+)\]/.exec(lines[j]);
        if (tags) op.tag = tags[1];
        if (/^ {6}security:\s*\[\]/.test(lines[j])) op.auth = false;
      }
      operations.push(op);
    }
  }
  return { version, operations };
}

function cspAndHeaders() {
  const source = read("next.config.ts");
  const csp = /const contentSecurityPolicy = \[([\s\S]*?)\]\.join/.exec(source)?.[1] ?? "";
  const directives = [...csp.matchAll(/^\s*[`"](.+?)[`"],?\s*$/gm)].map((match) =>
    match[1]
      .replace(/\$\{connectSrc\}/, "'self' blob: data: + configured API and issuer origins (synced builds only)")
      .replace(/\$\{isDev \? " 'unsafe-eval'" : ""\}/, " ('unsafe-eval' in development only)"),
  );
  const headersBlock = /const securityHeaders = \[([\s\S]*?)\n\];/.exec(source)?.[1] ?? "";
  const headers = [...headersBlock.matchAll(/key:\s*"([^"]+)",\s*value:\s*(?:"([^"]+)"|\n?\s*"([^"]+)"|contentSecurityPolicy)/g)].map(
    (match) => [match[1], match[2] ?? match[3] ?? null],
  );
  return { directives, headers };
}

function ciJobs() {
  const rows = [];
  for (const file of walk(".github/workflows", (path) => /\.ya?ml$/.test(path))) {
    const text = read(file);
    const workflow = /^name:\s*(.+)$/m.exec(text)?.[1] ?? file;
    const triggers = /^on:\s*\n((?: {2}.+\n?)+)/m.exec(text)?.[1].match(/^ {2}(\w+):/gm)?.map((t) => t.trim().replace(":", "")) ?? [];
    const jobs = text.split(/^jobs:\s*$/m)[1] ?? "";
    for (const match of jobs.matchAll(/^ {2}([\w-]+):\s*\n(?: {4}.*\n)*? {4}name:\s*(.+)$/gm)) {
      // Spell out a matrix, such as "${{ matrix.browser }}", from the job's own values.
      const body = jobs.slice(match.index).split(/\n {2}[\w-]+:\s*\n/)[0];
      const name = match[2].trim().replace(/\$\{\{\s*matrix\.(\w+)\s*\}\}/g, (_, key) =>
        new RegExp(`^\\s+${key}:\\s*\\[([^\\]]+)\\]`, "m").exec(body)?.[1].split(",").map((v) => v.trim()).join(", ") ?? key,
      );
      rows.push([workflow, name, triggers.join(", "), `\`${file}\``]);
    }
  }
  return rows;
}

function envVars() {
  const readers = [
    ["app/lib/platform/config.ts", "App (build time)"],
    ["next.config.ts", "App (build time)"],
    ["server/src/config.ts", "API (runtime)"],
    ["server/src/main.ts", "API (runtime)"],
    ["scripts/dev-sync.mjs", "Dev tooling"],
    ["playwright.config.ts", "Tests"],
    ["playwright.sync.config.ts", "Tests"],
    ["scripts/security/scan.mjs", "Security scan"],
  ];
  const documented = ["docs/self-hosting.md", "server/.env.example", "CONTRIBUTING.md", "docs/installation-and-administration.md"]
    .filter((path) => existsSync(join(root, path)))
    // Only what people wrote counts: generated tables (this one included) are left out.
    .map((path) => read(path).replace(/<!-- generated:([\w-]+) -->[\s\S]*?<!-- \/generated:\1 -->/g, ""))
    .join("\n");
  const seen = new Map();
  for (const [file, where] of readers) {
    if (!existsSync(join(root, file))) continue;
    const text = read(file);
    const names = new Set([
      ...[...text.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]),
      ...[...text.matchAll(/env(?:\[|, )"([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1]),
      ...[...text.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]),
    ]);
    for (const name of names) {
      if (name.endsWith("_")) continue; // a prefix in a comment, such as NEXT_PUBLIC_…
      if (["NODE_ENV", "CI"].includes(name) && where !== "API (runtime)") continue;
      const entry = seen.get(name) ?? { where: new Set(), files: new Set() };
      entry.where.add(where);
      entry.files.add(`\`${file}\``);
      seen.set(name, entry);
    }
  }
  return [...seen.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, entry]) => [
      `\`${name}\``,
      [...entry.where].join(", "),
      [...entry.files].join(", "),
      documented.includes(name) ? "yes" : "**no**",
    ]);
}

// ------------------------------------------------------------ security

const SEVERITY_ORDER = ["critical", "high", "medium", "low", "info"];
// Decisions that clear a finding. "planned" records an intended fix and leaves it open.
const RESOLVING = new Set(["accepted", "false-positive", "mitigated", "fixed"]);
const isBlocking = (finding, triage) =>
  ["critical", "high"].includes(finding.severity) && !RESOLVING.has(triage[finding.key]?.status);

function securityData() {
  const results = readJson("docs/reports/security/results.json", null);
  const triage = readJson("docs/reports/security/triage.json", { findings: {} }).findings ?? {};
  return { results, triage };
}

function countBySeverity(findings) {
  const counts = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0]));
  for (const finding of findings) counts[finding.severity] = (counts[finding.severity] ?? 0) + 1;
  return counts;
}

const firstSentence = (text) => {
  const sentence = String(text).split(/(?<=[.!?])\s/)[0];
  return sentence.length > 160 ? `${sentence.slice(0, 157)}...` : sentence;
};

function statusOf(finding, triage) {
  const decision = triage[finding.key];
  if (isBlocking(finding, triage)) return decision ? "**Open: fix planned, blocks release**" : "**Open: blocks release**";
  if (!decision) return "Open: not triaged";
  return { accepted: "Accepted risk", "false-positive": "False positive", fixed: "Fixed", mitigated: "Mitigated", planned: "Open: fix planned" }[decision.status] ?? decision.status;
}

// ------------------------------------------------------------ mutation testing

const mutationResults = () => readJson("docs/reports/mutation/results.json", null);

/** Detected = killed or timed out. The score is over every mutant that could be tested; "covered" leaves out code no test runs. */
function mutationScore(counts) {
  const detected = counts.killed + counts.timeout;
  const covered = detected + counts.survived;
  const percent = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : "n/a");
  return { score: percent(detected, covered + counts.noCoverage), covered: percent(detected, covered) };
}

const mutationTotals = (files) =>
  files.reduce(
    (sum, file) => Object.fromEntries(Object.keys(sum).map((key) => [key, sum[key] + file[key]])),
    { killed: 0, timeout: 0, survived: 0, noCoverage: 0, errors: 0, ignored: 0 },
  );

// ------------------------------------------------------------ generators

const generators = {
  "readme-reports"() {
    const { results, triage } = securityData();
    let security = "Not yet run: `npm run security:scan`.";
    if (results) {
      // The same issue found by two scans (the ZAP baseline and full scan) counts once.
      const all = [...new Map(results.tools.flatMap((tool) => tool.findings).map((f) => [f.key, f])).values()];
      const open = all.filter((f) => isBlocking(f, triage)).length;
      const counts = countBySeverity(all);
      security = `Last scan ${results.scannedAt.slice(0, 10)} at \`${results.commit}\` (${results.mode}): ${counts.critical} critical, ${counts.high} high, ${counts.medium} medium, ${counts.low} low, ${counts.info} informational (unique findings); ${open} open high or critical (blocking).`;
    }
    const tested = mutationResults();
    const mutation = tested
      ? `Last run ${tested.testedAt.slice(0, 10)}: ${mutationScore(mutationTotals(tested.files)).score} mutation score over ${tested.files.length} files.`
      : "Not yet run: `npm run test:mutation`.";
    return table(
      ["Document", "What it covers", "Status"],
      [
        ["[Security report](docs/reports/security-report.md)", "SAST (Semgrep, Gitleaks, npm audit) and DAST (OWASP ZAP baseline, full and API scans): findings and triage", security],
        ["[Mutation testing report](docs/reports/mutation-report.md)", "How well the unit tests catch deliberate bugs in the security and core logic (StrykerJS): scores per file and what survived", mutation],
        ["[Architecture report](docs/reports/architecture.md)", "Components, data flow, trust boundaries, routes, modules, the API surface, security headers", "Generated sections checked in CI"],
        ["[Installation and administration guide](docs/installation-and-administration.md)", "Installing, building, deploying, configuring, operating, upgrading, backing up and troubleshooting", "Generated sections checked in CI"],
        ["[Technology and system requirements](docs/reports/technology-and-system-requirements.md)", "Runtimes, browsers, hardware, network, every dependency with its version and license", "Generated sections checked in CI"],
        ["[Self-hosting guide](docs/self-hosting.md)", "Synced mode: identity providers, the sync API, organizations, plugging in another backend", "Maintained by hand"],
        ["[API contract](docs/api/openapi.yaml)", `OpenAPI 3.1 description of the sync API (v${openApi().version})`, "Source of truth"],
        ["[SOC 2 readiness](docs/compliance/soc2.md)", "Controls, evidence, and the CSP rationale", "Maintained by hand"],
        ["[Accessibility conformance](docs/compliance/accessibility-conformance.md)", "WCAG 2.2 AA and ATAG 2.0 AA for the app's own interface", "Maintained by hand"],
        ["[Security policy](SECURITY.md)", "How to report a vulnerability, and what to expect", "Maintained by hand"],
        ["[Contributing](CONTRIBUTING.md)", "Setup, checks, tests, and the rules every change follows", "Maintained by hand"],
      ],
    );
  },

  "security-summary"() {
    const { results, triage } = securityData();
    if (!results) return "_No scan has been recorded yet. Run `npm run security:scan`._";
    const rows = results.tools.map((tool) => {
      const counts = countBySeverity(tool.findings);
      const open = tool.findings.filter((f) => isBlocking(f, triage)).length;
      return [
        tool.kind,
        tool.tool,
        tool.version,
        tool.target,
        `${tool.scannedAt.slice(0, 10)} (\`${tool.commit}\`, ${tool.mode})`,
        counts.critical + counts.high,
        counts.medium,
        counts.low,
        counts.info,
        open,
      ];
    });
    return [
      `Results recorded in [\`security/results.json\`](security/results.json). Last run: ${results.scannedAt.slice(0, 10)}, commit \`${results.commit}\`, ${results.mode} mode.`,
      "",
      table(["Type", "Tool", "Version", "Target", "Scanned", "High+", "Medium", "Low", "Info", "Blocking"], rows),
    ].join("\n");
  },

  "security-findings"() {
    const { results, triage } = securityData();
    if (!results) return "_No scan has been recorded yet._";
    const rows = results.tools
      .flatMap((tool) => tool.findings.map((finding) => ({ ...finding, tool: tool.tool })))
      .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || a.tool.localeCompare(b.tool) || a.key.localeCompare(b.key))
      .map((f) => [
        f.severity,
        f.tool,
        firstSentence(f.title),
        f.cwe?.join(", ") || "",
        f.location,
        statusOf(f, triage),
        triage[f.key]?.reason ?? "",
      ]);
    return table(["Severity", "Tool", "Finding", "CWE", "Where", "Status", "Decision"], rows);
  },

  "mutation-summary"() {
    const results = mutationResults();
    if (!results) return "_No run has been recorded yet. Run `npm run test:mutation`._";
    const row = (name, counts) => {
      const { score, covered } = mutationScore(counts);
      return [name, score, covered, counts.killed, counts.timeout, counts.survived, counts.noCoverage];
    };
    return [
      `Results recorded in [\`mutation/results.json\`](mutation/results.json). Last full run: ${results.testedAt.slice(0, 10)}, commit \`${results.commit}\`${results.uncommittedChanges ? " plus the changes committed with these results" : ""}, StrykerJS ${results.stryker}. A score below ${results.threshold}% fails the run.`,
      "",
      table(
        ["File", "Score", "Score, covered code", "Killed", "Timed out", "Survived", "No test runs it"],
        [...results.files.map((file) => row(`\`${file.file}\``, file)), row("**All files**", mutationTotals(results.files))],
      ),
    ].join("\n");
  },

  "security-headers"() {
    const { directives, headers } = cspAndHeaders();
    return [
      table(["Header", "Value"], headers.map(([key, value]) => [`\`${key}\``, value ? `\`${value}\`` : "The directives below"])),
      "",
      "Content Security Policy directives (default build):",
      "",
      ...directives.map((directive) => `- \`${directive}\``),
    ].join("\n");
  },

  routes() {
    return table(
      ["Route", "Page", "Purpose", "Available in", "Source"],
      routes().map((r) => [`\`${r.route}\``, r.title, r.description, SYNC_ONLY.has(r.route) ? "Synced builds" : "Every build", `\`${r.file}\``]),
    );
  },

  modules() {
    const groups = [
      ["app/components", "UI components"],
      ["app/components/template-studio", "Template builder"],
      ["app/components/template-studio/blocks", "Template builder blocks"],
      ["app/components/org", "Organizations UI (synced)"],
      ["app/lib", "Shared logic"],
      ["app/lib/pdf-engine", "PDF engine (Web Worker)"],
      ["app/lib/pdf-audit", "PDF audit"],
      ["app/lib/platform", "Platform layer (storage, sync, auth)"],
      ["app/lib/platform/adapters", "Platform adapters"],
      ["app/lib/premade-templates", "Ready-made templates"],
      ["app/lib/spreadsheet", "CSV and XLSX import"],
      ["server/src", "Reference API"],
      ["server/src/org", "Reference API: organizations"],
      ["server/src/repos", "Reference API: record stores"],
      ["server/src/blobs", "Reference API: image stores"],
    ];
    return table(
      ["Directory", "Role", "Files", "Contents"],
      groups
        .filter(([dir]) => existsSync(join(root, dir)))
        .map(([dir, role]) => {
          const files = readdirSync(join(root, dir)).filter((name) => /\.(tsx?|mjs|json)$/.test(name)).sort();
          return [`\`${dir}/\``, role, files.length, files.map((f) => f.replace(/\.(tsx?|mjs)$/, "")).join(", ")];
        }),
    );
  },

  "api-endpoints"() {
    const { version, operations } = openApi();
    return [
      `Contract version ${version}, ${operations.length} operations.`,
      "",
      table(
        ["Method", "Path", "Area", "Summary", "Token"],
        operations.map((op) => [op.method, `\`${op.path}\``, op.tag || "Health", op.summary, op.auth ? "Required" : "None"]),
      ),
    ].join("\n");
  },

  "deps-app"() {
    return table(["Package", "Declared", "Locked", "License"], dependencyRows("package.json", "package-lock.json", "dependencies"));
  },
  "deps-app-dev"() {
    return table(["Package", "Declared", "Locked", "License"], dependencyRows("package.json", "package-lock.json", "devDependencies"));
  },
  "deps-server"() {
    return table(["Package", "Declared", "Locked", "License"], [
      ...dependencyRows("server/package.json", "server/package-lock.json", "dependencies"),
      ...dependencyRows("server/package.json", "server/package-lock.json", "devDependencies").map((row) => [row[0] + " (dev)", ...row.slice(1)]),
    ]);
  },

  runtime() {
    const app = readJson("package.json");
    const server = readJson("server/package.json");
    const locked = lockVersions("package-lock.json");
    const ciNode = [...new Set([...read(".github/workflows/ci.yml").matchAll(/node-version:\s*(\S+)/g)].map((m) => m[1]))].join(", ");
    const dockerBase = /^FROM\s+(\S+)/m.exec(read("server/Dockerfile"))?.[1];
    const lockCount = (path) => Object.keys(readJson(path).packages ?? {}).filter(Boolean).length;
    return table(
      ["Component", "Requirement", "Source"],
      [
        ["Node.js (app: build, dev, `next start`)", `${app.engines?.node ?? "22 (see CONTRIBUTING.md)"}; CI uses ${ciNode}`, "`CONTRIBUTING.md`, `.github/workflows/ci.yml`"],
        ["Node.js (reference API)", server.engines?.node ?? "", "`server/package.json` `engines`"],
        ["npm", "The version bundled with Node.js; lockfile v" + readJson("package-lock.json").lockfileVersion, "`package-lock.json`"],
        ["Next.js", locked("next").version, "`package-lock.json`"],
        ["React", locked("react").version, "`package-lock.json`"],
        ["TypeScript", locked("typescript").version, "`package-lock.json`"],
        ["API container base image", `\`${dockerBase}\``, "`server/Dockerfile`"],
        ["Installed packages (app)", `${lockCount("package-lock.json")} (direct and transitive)`, "`package-lock.json`"],
        ["Installed packages (API)", `${lockCount("server/package-lock.json")} (direct and transitive)`, "`server/package-lock.json`"],
      ],
    );
  },

  browsers() {
    const text = read("playwright.config.ts");
    const projects = [...text.matchAll(/name:\s*"(\w+)",\s*\n\s*use:\s*\{\s*\.\.\.devices\["([^"]+)"\]/g)];
    const engines = { chromium: "Chrome, Edge, and other Chromium browsers", firefox: "Firefox", webkit: "Safari (macOS and iOS)" };
    return table(
      ["Engine tested in CI", "Browsers it stands for", "Playwright device"],
      projects.map((m) => [m[1], engines[m[1]] ?? "", m[2]]),
    );
  },

  "static-assets"() {
    const files = (dir, pattern) => walk(dir, (path) => pattern.test(path));
    const total = (list) => list.reduce((sum, file) => sum + statSync(join(root, file)).size, 0);
    const fonts = files("public/pdf-fonts", /\.(ttf|otf)$/);
    const wasm = files("public/pdf-engine", /\.wasm$/);
    return table(
      ["Asset", "Files", "Size", "Loaded"],
      [
        ["PDF fonts (`public/pdf-fonts/`)", fonts.length, sizeOf(total(fonts)), "On demand, per script used in a document, then cached by the browser"],
        ["HarfBuzz WebAssembly (`public/pdf-engine/`)", wasm.length, sizeOf(total(wasm)), "On first preview or PDF"],
      ],
    );
  },

  "env-vars"() {
    return table(["Variable", "Read by", "File", "Documented"], envVars());
  },

  "npm-scripts"() {
    const rows = [];
    for (const [pkgPath, where] of [["package.json", "repository root"], ["server/package.json", "`server/`"]]) {
      for (const [name, command] of Object.entries(readJson(pkgPath).scripts ?? {})) {
        rows.push([`\`npm run ${name}\``, where, `\`${command}\``]);
      }
    }
    return table(["Command", "Run from", "Runs"], rows);
  },

  "ci-jobs"() {
    return table(["Workflow", "Job", "Runs on", "File"], ciJobs());
  },
};

// ------------------------------------------------------------ apply

const targets = ["README.md", ...walk("docs", (path) => path.endsWith(".md"))];
const BLOCK = /(<!-- generated:([\w-]+) -->)\n[\s\S]*?\n?(<!-- \/generated:\2 -->)/g;
const stale = [];
const unknown = [];

for (const file of targets) {
  const raw = readRaw(file);
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const before = raw.replace(/\r\n/g, "\n");
  const after = before.replace(BLOCK, (_, open, name, close) => {
    const generate = generators[name];
    if (!generate) {
      unknown.push(`${file}: ${name}`);
      return _;
    }
    return `${open}\n${generate().trimEnd()}\n${close}`;
  });
  if (after !== before) {
    stale.push(file);
    if (!check) writeFileSync(join(root, file), eol === "\n" ? after : after.replace(/\n/g, eol));
  }
}

if (unknown.length) {
  console.error(`Unknown generated blocks:\n  ${unknown.join("\n  ")}`);
  process.exit(1);
}
if (check) {
  if (stale.length) {
    console.error(`These documents are out of date with the code:\n  ${stale.join("\n  ")}\nRun \`npm run docs:update\` and commit the result.`);
    process.exit(1);
  }
  console.log("Generated documentation is up to date.");
} else {
  console.log(stale.length ? `Updated: ${stale.join(", ")}` : "Generated documentation was already up to date.");
}
