#!/usr/bin/env node
/**
 * Runs the security scans behind docs/reports/security-report.md and records
 * a summary of what they found in docs/reports/security/results.json.
 *
 *   npm run security:scan                 everything (needs Docker)
 *   npm run security:scan -- --quick      ZAP passive scans only, no active attack
 *   npm run security:scan -- --only=sast  Semgrep, Gitleaks and npm audit
 *   npm run security:scan -- --only=dast  OWASP ZAP only
 *   npm run security:scan -- --skip-build reuse the existing .next build
 *   npm run security:scan -- --gate       exit 1 on an untriaged high or critical finding
 *
 * SAST (static):  Semgrep (OWASP Top 10, TypeScript, React, Node.js, secrets
 *                 rules), Gitleaks over the whole git history, and npm audit
 *                 for the app and server/.
 * DAST (dynamic): OWASP ZAP against a production build of the app in its
 *                 default local mode (baseline passive scan, then a full
 *                 active scan with the AJAX spider), and the ZAP API scan
 *                 against the reference API (server/) driven by
 *                 docs/api/openapi.yaml, signed in with development sign-in
 *                 as an organization admin so every route is reachable.
 *
 * Every scanner runs from its official container image, so the only thing a
 * machine needs is Docker. Nothing is scanned except local processes this
 * script starts: no user content exists, and nothing is sent to a third
 * party beyond Semgrep downloading its public rule packs.
 *
 * Raw reports (HTML and JSON) go to .security-scan/ (git-ignored; CI uploads
 * them as an artifact). Triage decisions live in
 * docs/reports/security/triage.json and are never overwritten.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = join(root, ".security-scan");
const resultsPath = join(root, "docs", "reports", "security", "results.json");
const triagePath = join(root, "docs", "reports", "security", "triage.json");

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
const only = option("only");
const runSast = !only || only === "sast";
const runDast = !only || only === "dast";
const quick = flag("quick");
const gate = flag("gate");
const isWindows = process.platform === "win32";
const npm = isWindows ? "npm.cmd" : "npm";
const npx = isWindows ? "npx.cmd" : "npx";

// Preferred ports; a busy one is swapped for a free one (see choosePort).
const PREFERRED_APP_PORT = Number(process.env.SCAN_APP_PORT ?? 3210);
const PREFERRED_API_PORT = Number(process.env.SCAN_API_PORT ?? 8797);
// Containers reach the host through this name; --add-host makes it work on Linux too.
const HOST = "host.docker.internal";
const IMAGES = {
  zap: "ghcr.io/zaproxy/zaproxy:stable",
  semgrep: "semgrep/semgrep:latest",
  gitleaks: "zricethezav/gitleaks:latest",
};

function log(message) {
  console.log(`\n[security] ${message}`);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    shell: isWindows && !command.endsWith(".exe") && command !== "docker",
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function docker(dockerArgs, options) {
  return run("docker", dockerArgs, options);
}

/**
 * A scanner that did not produce its report must stop the run: recording it
 * as "no findings" would be a false result.
 */
function requireReport(path, tool, result) {
  if (!existsSync(path)) {
    throw new Error(`${tool} did not produce ${path} (exit ${result?.status ?? "?"}). Nothing was recorded.`);
  }
  return readJson(path);
}

/** Docker on Windows wants C:/… style paths for bind mounts. */
function mountPath(path) {
  return isWindows ? path.replace(/\\/g, "/") : path;
}

function readJson(path, fallback = null) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
}

function imageVersion(image, versionArgs) {
  const result = docker(["run", "--rm", image, ...versionArgs], { capture: true });
  return (result.stdout || result.stderr || "").trim().split(/\r?\n/).pop() ?? "unknown";
}

// ---------------------------------------------------------------- servers

const children = [];

function startProcess(name, command, commandArgs, cwd, env) {
  const child = spawn(command, commandArgs, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    shell: isWindows,
    // Its own process group, so stopAll can stop the server npm or npx
    // started, not only npm or npx (which don't pass signals on).
    detached: !isWindows,
  });
  const lines = [];
  child.stdout.on("data", (chunk) => lines.push(chunk.toString()));
  child.stderr.on("data", (chunk) => lines.push(chunk.toString()));
  child.on("exit", (code) => {
    if (code && !child.stopping) console.error(`[${name}] exited with ${code}\n${lines.join("").slice(-2000)}`);
  });
  children.push(child);
  return child;
}

function stopAll() {
  for (const child of children) {
    child.stopping = true;
    if (child.exitCode !== null) continue;
    if (isWindows) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    else {
      try {
        process.kill(-child.pid, "SIGKILL"); // the whole group
      } catch {
        child.kill("SIGKILL");
      }
    }
    // A leftover grandchild must not keep these pipes, and so this script, alive.
    child.stdout?.destroy();
    child.stderr?.destroy();
  }
}
process.on("exit", stopAll);
process.on("SIGINT", () => process.exit(130));

/** True when nothing listens on `port`, on loopback or on every interface. */
function portFree(port) {
  const tryHost = (host) =>
    new Promise((resolve) => {
      const probe = createServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, host, () => probe.close(() => resolve(true)));
    });
  return tryHost("127.0.0.1").then((loopback) => loopback && tryHost("0.0.0.0"));
}

/**
 * The preferred port if it is free, otherwise one the OS picks. Another
 * program can share a port on a different address (127.0.0.1 versus
 * 0.0.0.0), and Docker Desktop routes host.docker.internal to the host's
 * loopback, so a busy port would send the scan to the wrong program.
 */
async function choosePort(preferred, name) {
  if (await portFree(preferred)) return preferred;
  const port = await new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, "0.0.0.0", () => {
      const { port: picked } = probe.address();
      probe.close(() => resolve(picked));
    });
  });
  log(`Port ${preferred} is in use by another program; the ${name} uses ${port} instead.`);
  return port;
}

/**
 * Waits until `url` answers and `isOurs` recognizes the reply, so the scan
 * never runs against some other program that answers on the same port.
 */
async function waitFor(url, isOurs, timeoutMs = 120_000) {
  const started = Date.now();
  let last = "no reply";
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      const body = await response.text();
      if (isOurs(response, body)) return;
      last = `${response.status} ${body.slice(0, 80)}`;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${url} did not answer as expected within ${timeoutMs / 1000}s (last reply: ${last})`);
}

/** Checks that the scanner's container reaches the same server, and returns the reply. */
function verifyFromContainer(url, marker, name) {
  const result = docker(
    ["run", "--rm", "--add-host", `${HOST}:host-gateway`, "--entrypoint", "curl", IMAGES.zap, "-s", "-i", "--max-time", "20", url],
    { capture: true },
  );
  const reply = `${result.stdout}`;
  if (!reply.toLowerCase().includes(marker.toLowerCase())) {
    throw new Error(`From inside Docker, ${url} is not the ${name} (reply: ${reply.split(/\r?\n/).slice(0, 1).join(" ") || result.stderr}). Nothing was scanned.`);
  }
}

const isApp = (response) => (response.headers.get("content-security-policy") ?? "").includes("wasm-unsafe-eval");
const isApi = (response, body) => response.status === 200 && body.trim() === '{"ok":true}' && (response.headers.get("content-security-policy") ?? "") === "default-src 'none'; frame-ancestors 'none'";

// ---------------------------------------------------------------- SAST

function semgrep() {
  log("SAST: Semgrep");
  const configs = ["p/owasp-top-ten", "p/typescript", "p/javascript", "p/react", "p/nodejs", "p/secrets", "p/dockerfile"];
  const result = docker([
    "run", "--rm",
    "-v", `${mountPath(root)}:/src`,
    "-w", "/src",
    IMAGES.semgrep,
    "semgrep", "scan",
    ...configs.flatMap((config) => ["--config", config]),
    "--metrics=off", "--jobs", "4",
    "--json", "--output", "/src/.security-scan/semgrep.json",
    "--exclude", "node_modules", "--exclude", ".next", "--exclude", ".next-sync",
    "--exclude", "tests/fixtures", "--exclude", "public", "--exclude", ".security-scan",
    "--exclude", "test-results", "--exclude", ".stryker-tmp", "--exclude", "reports/mutation",
  ]);
  const report = requireReport(join(out, "semgrep.json"), "Semgrep", result);
  const severity = { ERROR: "high", WARNING: "medium", INFO: "low" };
  return {
    tool: "Semgrep",
    kind: "SAST",
    version: report.version ?? imageVersion(IMAGES.semgrep, ["semgrep", "--version"]),
    target: `Source code (${configs.join(", ")})`,
    findings: report.results.map((result) => ({
      key: `semgrep:${result.check_id.split(".").pop()}:${result.path}:${codeHash(result)}`,
      rule: result.check_id.split(".").pop(),
      ruleId: result.check_id,
      title: (result.extra.message ?? "").split("\n")[0].slice(0, 200),
      severity: severity[result.extra.severity] ?? "low",
      location: `${result.path}:${result.start.line}`,
      cwe: [].concat(result.extra.metadata?.cwe ?? []).map((cwe) => String(cwe).split(":")[0]),
    })),
    errors: report.errors?.length ?? 0,
  };
}

/**
 * A hash of the matched source, not its line number, so a triage decision
 * survives edits elsewhere in the file. Read from the file itself: Semgrep's
 * own `extra.lines` says "requires login" without a Semgrep account.
 */
function codeHash(result) {
  let code = String(result.start.line);
  try {
    code = readFileSync(join(root, result.path), "utf8")
      .split(/\r?\n/)
      .slice(result.start.line - 1, result.end.line)
      .map((line) => line.trim())
      .join("\n");
  } catch {
    // keep the line number
  }
  return createHash("sha256").update(code).digest("hex").slice(0, 12);
}

function gitleaks() {
  log("SAST: Gitleaks (secrets in the whole git history)");
  const result = docker([
    "run", "--rm",
    "-v", `${mountPath(root)}:/repo`,
    "--entrypoint", "sh",
    IMAGES.gitleaks,
    "-c",
    "git config --global --add safe.directory /repo && gitleaks git /repo --redact --no-banner --exit-code 0 --report-format json --report-path /repo/.security-scan/gitleaks.json",
  ]);
  const report = requireReport(join(out, "gitleaks.json"), "Gitleaks", result);
  return {
    tool: "Gitleaks",
    kind: "SAST",
    version: imageVersion(IMAGES.gitleaks, ["version"]),
    target: "Every commit in the git history",
    findings: report.map((leak) => ({
      key: `gitleaks:${leak.Fingerprint ?? `${leak.Commit}:${leak.File}:${leak.RuleID}:${leak.StartLine}`}`,
      rule: leak.RuleID,
      ruleId: leak.RuleID,
      title: leak.Description,
      severity: "high",
      location: `${leak.File}:${leak.StartLine} (${String(leak.Commit).slice(0, 7)})`,
      cwe: ["CWE-798"],
    })),
  };
}

function npmAudit(label, cwd) {
  log(`SAST: npm audit (${label})`);
  const result = run(npm, ["audit", "--json"], { cwd, capture: true });
  const report = JSON.parse(result.stdout || "{}");
  if (!report.metadata) throw new Error(`npm audit (${label}) failed: ${result.stderr || result.stdout}`);
  const findings = Object.values(report.vulnerabilities ?? {}).map((vuln) => {
    const advisory = vuln.via.find((via) => typeof via === "object");
    return {
      key: `npm-audit:${label}:${vuln.name}:${advisory?.source ?? vuln.range}`,
      rule: advisory?.url?.split("/").pop() ?? "transitive",
      ruleId: advisory?.url ?? vuln.name,
      title: `${vuln.name} ${vuln.range}: ${advisory?.title ?? `via ${vuln.via.join(", ")}`}`,
      severity: vuln.severity === "moderate" ? "medium" : vuln.severity,
      location: `${label === "app" ? "" : `${label}/`}package-lock.json (${vuln.isDirect ? "direct" : "transitive"})`,
      cwe: advisory?.cwe ?? [],
    };
  });
  return {
    tool: `npm audit (${label})`,
    kind: "SCA",
    version: run(npm, ["--version"], { capture: true }).stdout.trim(),
    target: `${label === "app" ? "" : `${label}/`}package-lock.json, ${report.metadata?.dependencies?.total ?? "?"} packages`,
    findings,
  };
}

// ---------------------------------------------------------------- DAST

function zap(script, scriptArgs, reportName) {
  const result = docker([
    "run", "--rm",
    "--add-host", `${HOST}:host-gateway`,
    "-v", `${mountPath(out)}:/zap/wrk:rw`,
    "-t", IMAGES.zap,
    script, ...scriptArgs,
    "-J", `${reportName}.json`, "-r", `${reportName}.html`,
    "-I", // warnings and failures are judged here, against triage.json, not by ZAP's exit code
  ]);
  const report = requireReport(join(out, `${reportName}.json`), `ZAP (${script})`, result);
  const risk = { "3": "high", "2": "medium", "1": "low", "0": "info" };
  const findings = [];
  for (const site of report.site ?? []) {
    for (const alert of site.alerts ?? []) {
      const uris = [...new Set((alert.instances ?? []).map((instance) => instance.uri.replace(/^https?:\/\/[^/]+/, "")))];
      findings.push({
        // alertRef tells apart alerts one rule raises (10055-4 and 10055-6 are
        // both CSP); the target, not the scan, so the baseline and the full
        // scan of the app share one triage decision.
        key: `zap:${reportName.includes("api") ? "api" : "app"}:${alert.alertRef ?? alert.pluginid}`,
        rule: alert.alertRef ?? alert.pluginid,
        ruleId: `ZAP ${alert.alertRef ?? alert.pluginid}`,
        title: alert.name ?? alert.alert,
        severity: risk[alert.riskcode] ?? "info",
        confidence: alert.confidence,
        location: `${uris.length} URL${uris.length === 1 ? "" : "s"}${uris.length ? `, e.g. ${uris[0] || "/"}` : ""}`,
        cwe: alert.cweid && alert.cweid !== "-1" ? [`CWE-${alert.cweid}`] : [],
      });
    }
  }
  return { findings, version: report["@version"] ?? "unknown", generated: report["@generated"] };
}

async function dast() {
  if (!flag("skip-build") || !existsSync(join(root, ".next", "BUILD_ID"))) {
    log("Building the app in its default local mode");
    const env = { ...process.env };
    for (const name of Object.keys(env)) if (name.startsWith("NEXT_PUBLIC_A11Y_")) delete env[name];
    const build = run(npm, ["run", "build"], { env });
    if (build.status !== 0) throw new Error("next build failed");
  }
  if (!existsSync(join(root, "server", "node_modules"))) {
    run(npm, ["ci"], { cwd: join(root, "server") });
  }

  const APP_PORT = await choosePort(PREFERRED_APP_PORT, "app");
  const API_PORT = await choosePort(PREFERRED_API_PORT, "API");
  log(`Starting the app on :${APP_PORT} and the reference API on :${API_PORT}`);
  startProcess("app", npx, ["next", "start", "-p", String(APP_PORT), "-H", "0.0.0.0"], root, { NODE_ENV: "production" });
  startProcess("api", npm, ["start"], join(root, "server"), {
    HOST: "0.0.0.0",
    PORT: String(API_PORT),
    A11Y_AUTH: "dev",
    A11Y_DB: "memory",
    A11Y_ORG: "on",
    A11Y_ORG_ADMINS: "dev:zap",
    A11Y_ORG_JOIN: "open",
    A11Y_ALLOWED_ORIGINS: `http://localhost:${APP_PORT}`,
    NODE_ENV: "development",
  });
  await waitFor(`http://127.0.0.1:${APP_PORT}/`, isApp);
  await waitFor(`http://127.0.0.1:${API_PORT}/healthz`, isApi);
  verifyFromContainer(`http://${HOST}:${APP_PORT}/`, "wasm-unsafe-eval", "A11y Studio app");
  verifyFromContainer(`http://${HOST}:${API_PORT}/healthz`, '{"ok":true}', "A11y Studio API");
  // The API scan must be signed in, or it only tests the 401 reply.
  const me = await fetch(`http://127.0.0.1:${API_PORT}/v1/me`, { headers: { Authorization: "Bearer dev:zap" } });
  if (me.status !== 200) throw new Error(`The scanner could not sign in to the API (GET /v1/me returned ${me.status}). Nothing was scanned.`);

  const appUrl = `http://${HOST}:${APP_PORT}`;
  const results = [];

  log("DAST: ZAP baseline (passive) against the app");
  const baseline = zap("zap-baseline.py", ["-t", appUrl, "-j", "-m", "2"], "zap-app-baseline");
  results.push({
    tool: "OWASP ZAP baseline",
    kind: "DAST",
    version: baseline.version,
    target: "Production build, local mode: spider + AJAX spider, passive rules",
    findings: baseline.findings,
  });

  if (!quick) {
    log("DAST: ZAP full scan (active) against the app");
    const full = zap(
      "zap-full-scan.py",
      ["-t", appUrl, "-j", "-m", "3", "-z", "-config ajaxSpider.maxDuration=4 -config scanner.maxScanDurationInMins=30"],
      "zap-app-full",
    );
    results.push({
      tool: "OWASP ZAP full scan",
      kind: "DAST",
      version: full.version,
      target: "Production build, local mode: spider + AJAX spider, active attack rules",
      findings: full.findings,
    });
  }

  log("DAST: ZAP API scan against the reference API (OpenAPI, signed in)");
  copyFileSync(join(root, "docs", "api", "openapi.yaml"), join(out, "openapi.yaml"));
  const auth = [
    "-config replacer.full_list(0).description=auth",
    "-config replacer.full_list(0).enabled=true",
    "-config replacer.full_list(0).matchtype=REQ_HEADER",
    "-config replacer.full_list(0).matchstr=Authorization",
    "-config replacer.full_list(0).regex=false",
    "-config replacer.full_list(0).replacement=Bearer\\ dev:zap",
  ].join(" ");
  const api = zap(
    "zap-api-scan.py",
    ["-t", "/zap/wrk/openapi.yaml", "-f", "openapi", "-O", `http://${HOST}:${API_PORT}`, ...(quick ? ["-S"] : []), "-z", auth],
    "zap-api",
  );
  results.push({
    tool: "OWASP ZAP API scan",
    kind: "DAST",
    version: api.version,
    target: `Reference API (server/), every route in docs/api/openapi.yaml, ${quick ? "passive" : "active"} rules, as an organization admin`,
    findings: api.findings,
  });

  stopAll();
  return results;
}

// ---------------------------------------------------------------- main

async function main() {
  const dockerUp = docker(["info", "--format", "{{.ServerVersion}}"], { capture: true });
  if (dockerUp.status !== 0) {
    console.error("Docker is not running. Start Docker Desktop (or the Docker daemon) and try again.");
    process.exit(2);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // The scanner images run as their own users (ZAP as "zap"), so on Linux
  // hosts the mounted report folder must be writable by them.
  if (!isWindows) spawnSync("chmod", ["777", out]);

  const needed = [...(runSast ? [IMAGES.semgrep, IMAGES.gitleaks] : []), ...(runDast ? [IMAGES.zap] : [])];
  for (const image of needed) {
    log(`Pulling ${image}`);
    docker(["pull", "-q", image]);
  }

  const previous = readJson(resultsPath, { tools: [] });
  const tools = [];
  if (runSast) {
    tools.push(semgrep(), gitleaks(), npmAudit("app", root), npmAudit("server", join(root, "server")));
  }
  if (runDast) tools.push(...(await dast()));

  // A partial run keeps the other tools' last results.
  const ran = new Set(tools.map((tool) => tool.kind === "DAST" ? "DAST" : "SAST"));
  const kept = previous.tools.filter((tool) => !ran.has(tool.kind === "DAST" ? "DAST" : "SAST"));
  const mode = quick ? "quick" : "full";
  const head = run("git", ["rev-parse", "--short", "HEAD"], { capture: true }).stdout.trim();
  const dirty = run("git", ["status", "--porcelain"], { capture: true }).stdout.trim() !== "";
  // "+changes": the working tree had uncommitted changes when it was scanned.
  const commit = dirty ? `${head}+changes` : head;
  const results = {
    scannedAt: new Date().toISOString(),
    commit,
    mode,
    tools: [...tools.map((tool) => ({ ...tool, scannedAt: new Date().toISOString(), commit, mode })), ...kept],
  };
  mkdirSync(dirname(resultsPath), { recursive: true });
  writeFileSync(resultsPath, `${JSON.stringify(results, null, 2)}\n`);
  log(`Wrote ${resultsPath}`);

  // Re-render the reports that show these results.
  run(process.execPath, [join(root, "scripts", "docs", "generate.mjs")]);

  const triage = readJson(triagePath, { findings: {} }).findings ?? {};
  // "planned" records an intended fix; it does not clear a high or critical finding.
  const resolving = new Set(["accepted", "false-positive", "mitigated", "fixed"]);
  const blocking = results.tools
    .flatMap((tool) => tool.findings.map((finding) => ({ ...finding, tool: tool.tool })))
    .filter((finding) => ["high", "critical"].includes(finding.severity) && !resolving.has(triage[finding.key]?.status));
  if (blocking.length) {
    console.error(`\n[security] ${blocking.length} untriaged high or critical finding(s):`);
    for (const finding of blocking) console.error(`  - ${finding.tool}: ${finding.title} (${finding.location}) [${finding.key}]`);
    console.error("Fix them, or record a decision for each key in docs/reports/security/triage.json.");
    if (gate) process.exit(1);
  } else {
    log("No untriaged high or critical findings.");
  }
  log(`Raw reports: ${out}`);
  // Exit now rather than wait for every handle to close: a server that
  // outlived stopAll would otherwise hang the run (and CI) until its timeout.
  process.exit(process.exitCode ?? 0);
}

main().catch((error) => {
  console.error(error);
  stopAll();
  process.exit(1);
});
