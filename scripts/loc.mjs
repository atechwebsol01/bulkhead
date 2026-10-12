#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Bulkhead LOC counter.
 *
 * Deliberately dependency-free and deterministic: the audit application quotes
 * a lines-of-code figure, so the number has to be reproducible by anyone who
 * clones the repo. `tokei` is the nicer tool, but requiring it would mean the
 * number in the application could not be checked without installing a binary.
 *
 * Counts, per file:
 *   total  -> every line in the file
 *   code   -> lines with actual source on them (comments and blanks removed)
 *
 * Block comments and line comments are stripped before counting, so a
 * well-commented file does not inflate its own code figure.
 *
 * Usage:
 *   node scripts/loc.mjs            human-readable report
 *   node scripts/loc.mjs --json     machine-readable (used by the docs build)
 *   node scripts/loc.mjs --check    fail if the audit-scope figure has drifted
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** Directories that are never part of the counted surface. */
const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  "target",
  ".git",
  ".turbo",
  "dist",
  "build",
  "coverage",
  ".anchor",
  "test-ledger",
]);

/**
 * The audited figure, and the single place it is enforced.
 *
 * It is quoted in README.md, docs/LINES_OF_CODE.md, docs/AUDIT_SCOPE.md and
 * submission/VAULTLINE_APPLICATION.md. Prose has no schema, so a script cannot
 * verify those four documents — rather than add a second source of truth, this
 * asserts the quantity they all describe. Adjusting the constant is therefore a
 * deliberate act, and the commit that adjusts it is the commit that should also
 * update the prose.
 */
const EXPECTED_PROGRAM_CODE = 1841;

/** How much drift is tolerated before `--check` fails. */
const LOC_DRIFT_TOLERANCE = 25;

/**
 * The bucket layout is intentional: an auditor should be able to see at a
 * glance how much of the repository they are being asked to review, and how
 * much of it is genuinely security-relevant.
 */
const BUCKETS = [
  {
    id: "program",
    label: "On-chain program (Rust) — IN AUDIT SCOPE",
    dir: "programs",
    exts: [".rs"],
  },
  {
    id: "program-tests",
    label: "Program integration tests (TypeScript)",
    dir: "tests",
    exts: [".ts"],
  },
  {
    id: "tooling",
    label: "Repo tooling (build/verification scripts)",
    dir: "scripts",
    exts: [".mjs", ".js", ".ts"],
  },
  {
    id: "frontend",
    label: "Frontend (Next.js / React) — out of audit scope",
    dir: "app",
    exts: [".ts", ".tsx", ".js", ".jsx", ".css", ".mjs"],
    ignoreExtra: new Set(["__tests__"]),
  },
];

function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.name !== ".") {
      // Skip dotfolders (.git, .next, .turbo) but not dotfiles we might want.
      if (entry.isDirectory()) continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      yield* walk(full);
    } else {
      yield full;
    }
  }
}

/**
 * Remove `//` line comments and `/* ... *​/` block comments while leaving
 * string and char literals untouched, so that a URL inside a string does not
 * get mistaken for a comment.
 */
function stripComments(source, { hashComments = false } = {}) {
  let out = "";
  let i = 0;
  const n = source.length;
  let state = "code"; // code | line | block | str | rawstr | chr

  while (i < n) {
    const c = source[i];
    const c2 = source[i + 1];

    if (state === "code") {
      if (c === "/" && c2 === "/") {
        state = "line";
        i += 2;
        continue;
      }
      if (hashComments && c === "#") {
        state = "line";
        i += 1;
        continue;
      }
      if (c === "/" && c2 === "*") {
        state = "block";
        i += 2;
        continue;
      }
      if (c === '"') {
        state = "str";
        out += c;
        i += 1;
        continue;
      }
      if (c === "r" && (c2 === '"' || c2 === "#")) {
        // Raw string: r"..." / r#"..."#
        let j = i + 1;
        let hashes = 0;
        while (source[j] === "#") {
          hashes += 1;
          j += 1;
        }
        if (source[j] === '"') {
          state = "rawstr";
          out += source.slice(i, j + 1);
          i = j + 1;
          continue;
        }
      }
      if (c === "'") {
        // Either a char literal or a Rust lifetime (`'info`). Only treat it as
        // a char literal when a closing quote appears within 3 characters.
        const close = source.indexOf("'", i + 1);
        if (close !== -1 && close - i <= 3) {
          out += source.slice(i, close + 1);
          i = close + 1;
          continue;
        }
      }
      out += c;
      i += 1;
      continue;
    }

    if (state === "line") {
      if (c === "\n") {
        out += c;
        state = "code";
      }
      i += 1;
      continue;
    }

    if (state === "block") {
      if (c === "*" && c2 === "/") {
        state = "code";
        i += 2;
        // Preserve the newlines so line numbers stay stable.
        continue;
      }
      if (c === "\n") out += c;
      i += 1;
      continue;
    }

    if (state === "str") {
      if (c === "\\") {
        out += c + (c2 ?? "");
        i += 2;
        continue;
      }
      if (c === '"') {
        state = "code";
        out += c;
        i += 1;
        continue;
      }
      out += c;
      i += 1;
      continue;
    }

    if (state === "rawstr") {
      // Walk back out through `"###`
      if (c === '"') {
        let j = i + 1;
        let hashes = 0;
        while (source[j] === "#") {
          hashes += 1;
          j += 1;
        }
        out += source.slice(i, j);
        i = j;
        state = "code";
        continue;
      }
      out += c;
      i += 1;
      continue;
    }
  }
  return out;
}

function countFile(absPath) {
  const raw = readFileSync(absPath, "utf8");
  const ext = extname(absPath);
  const hashComments = ext === ".sh" || ext === ".toml" || ext === ".yaml" || ext === ".yml";
  const stripped = stripComments(raw, { hashComments });

  const total = raw.length === 0 ? 0 : raw.split("\n").length - (raw.endsWith("\n") ? 1 : 0);
  const code = stripped
    .split("\n")
    .filter((line) => line.trim().length > 0).length;
  const blank = total - code;

  return { total, code, blank };
}

function collect(bucket) {
  const base = join(ROOT, bucket.dir);
  let exists = true;
  try {
    statSync(base);
  } catch {
    exists = false;
  }
  if (!exists) return { ...bucket, files: [], totals: { total: 0, code: 0, blank: 0 } };

  const files = [];
  for (const abs of walk(base)) {
    if (!bucket.exts.includes(extname(abs))) continue;
    if (bucket.ignoreExtra) {
      const parts = relative(base, abs).split(sep);
      if (parts.some((p) => bucket.ignoreExtra.has(p))) continue;
    }
    const rel = relative(ROOT, abs).split(sep).join("/");
    files.push({ path: rel, ...countFile(abs) });
  }
  files.sort((a, b) => b.code - a.code);

  const totals = files.reduce(
    (acc, f) => ({
      total: acc.total + f.total,
      code: acc.code + f.code,
      blank: acc.blank + f.blank,
    }),
    { total: 0, code: 0, blank: 0 },
  );

  return { ...bucket, files, totals };
}

const buckets = BUCKETS.map(collect);

const program = buckets.find((b) => b.id === "program").totals;
const files = buckets.find((b) => b.id === "program").files;

const json = process.argv.includes("--json");

/**
 * `--check` turns this report into a gate.
 *
 * Runs before any output and reports on stderr, so it is still meaningful when
 * combined with `--json` on stdout — a JSON consumer must not receive a failure
 * message inside its document.
 */
if (process.argv.includes("--check")) {
  const delta = program.code - EXPECTED_PROGRAM_CODE;
  console.error("");
  console.error("Drift check");
  console.error("-----------");
  console.error(
    `  expected ${EXPECTED_PROGRAM_CODE} code lines (+/-${LOC_DRIFT_TOLERANCE}), actual ${program.code}`,
  );
  if (Math.abs(delta) > LOC_DRIFT_TOLERANCE) {
    const verb = delta > 0 ? "grew" : "shrank";
    console.error("");
    console.error(
      `FAIL: the audited program ${verb} by ${Math.abs(delta)} code lines ` +
        `(now ${program.code}, expected ${EXPECTED_PROGRAM_CODE} +/-${LOC_DRIFT_TOLERANCE}).`,
    );
    console.error("      The figure is quoted in:");
    for (const doc of [
      "README.md",
      "docs/LINES_OF_CODE.md",
      "docs/AUDIT_SCOPE.md",
      "submission/VAULTLINE_APPLICATION.md",
    ]) {
      console.error(`        ${doc}`);
    }
    console.error("      Update those documents, then update EXPECTED_PROGRAM_CODE here.");
    process.exit(1);
  }
  console.error("  OK: within tolerance.");
  console.error("");
}

if (json) {
  console.log(
    JSON.stringify(
      {
        root: ROOT,
        buckets: buckets.map((b) => ({
          id: b.id,
          label: b.label,
          totals: b.totals,
          files: b.files,
        })),
        grand: buckets.reduce(
          (acc, b) => ({
            total: acc.total + b.totals.total,
            code: acc.code + b.totals.code,
            blank: acc.blank + b.totals.blank,
          }),
          { total: 0, code: 0, blank: 0 },
        ),
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const pad = (s, n) => String(s).padStart(n);
const padEnd = (s, n) => String(s).padEnd(n);

console.log("");
console.log("Bulkhead — lines of code");
console.log("========================");
console.log(`repo: ${ROOT}`);
console.log("");

for (const b of buckets) {
  console.log(`## ${b.label}`);
  if (b.files.length === 0) {
    console.log("   (no files)");
    console.log("");
    continue;
  }
  console.log(
    `   ${padEnd("file", 46)} ${pad("total", 7)} ${pad("code", 7)} ${pad("blank", 7)}`,
  );
  console.log(`   ${"-".repeat(46)} ${"-".repeat(7)} ${"-".repeat(7)} ${"-".repeat(7)}`);
  for (const f of b.files) {
    console.log(
      `   ${padEnd(f.path, 46)} ${pad(f.total, 7)} ${pad(f.code, 7)} ${pad(f.blank, 7)}`,
    );
  }
  console.log(`   ${"-".repeat(46)} ${"-".repeat(7)} ${"-".repeat(7)} ${"-".repeat(7)}`);
  console.log(
    `   ${padEnd(`${b.files.length} file(s)`, 46)} ${pad(b.totals.total, 7)} ${pad(b.totals.code, 7)} ${pad(b.totals.blank, 7)}`,
  );
  console.log("");
}

const grand = buckets.reduce(
  (acc, b) => ({
    total: acc.total + b.totals.total,
    code: acc.code + b.totals.code,
    blank: acc.blank + b.totals.blank,
  }),
  { total: 0, code: 0, blank: 0 },
);

console.log("Summary");
console.log("-------");
for (const b of buckets) {
  console.log(
    `  ${padEnd(b.id, 16)} ${pad(b.totals.code, 6)} code / ${pad(b.totals.total, 6)} total`,
  );
}
console.log(`  ${padEnd("GRAND TOTAL", 16)} ${pad(grand.code, 6)} code / ${pad(grand.total, 6)} total`);
console.log("");
console.log("Audit-scope figure (the one quoted in the Vaultline application):");
console.log(`  on-chain program: ${program.code} code / ${program.total} total, across ${files.length} files`);
console.log("");
