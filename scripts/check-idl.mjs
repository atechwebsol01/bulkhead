#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Bulkhead — interface guard.
 *
 * Verifies that the deployed program id, the one in `Anchor.toml` and the one
 * in `declare_id!` are the same string, and prints an inventory of the
 * program's public interface.
 *
 * The three-way check exists because a mismatched program id is a genuinely
 * nasty failure mode: the build succeeds, the tests pass against the locally
 * generated keypair, and the program is silently deployed to — or expected at —
 * the wrong address. Anything reading the IDL then derives PDAs that will never
 * resolve, and the error you get is "account does not exist", which points
 * nowhere useful.
 *
 * It also prints the interface inventory, which is the list an auditor
 * actually wants up front: every instruction, every account type, and the full
 * error table.
 *
 * Requires `anchor build` to have run at least once.
 *
 * Usage:
 *   node scripts/check-idl.mjs
 *   node scripts/check-idl.mjs --json
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const IDL_PATH = resolve(ROOT, "target/idl/bulkhead.json");
const ANCHOR_TOML = resolve(ROOT, "Anchor.toml");
const LIB_RS = resolve(ROOT, "programs/bulkhead/src/lib.rs");

const problems = [];
const warn = (msg) => problems.push(msg);

// ---------------------------------------------------------------------------
// Gather the three sources of truth
// ---------------------------------------------------------------------------

if (!existsSync(IDL_PATH)) {
  console.error(`error: ${IDL_PATH} not found. Run \`anchor build\` first.`);
  process.exit(1);
}

const idl = JSON.parse(readFileSync(IDL_PATH, "utf8"));

const toml = readFileSync(ANCHOR_TOML, "utf8");
const tomlIds = [...toml.matchAll(/^\s*bulkhead\s*=\s*"([^"]+)"/gm)].map((m) => m[1]);

const lib = readFileSync(LIB_RS, "utf8");
const declareId = lib.match(/declare_id!\(\s*"([^"]+)"\s*\)/)?.[1];

// ---------------------------------------------------------------------------
// Three-way agreement
// ---------------------------------------------------------------------------

const idlAddress = idl.address;

if (!idlAddress) warn(`IDL has no "address" field.`);
if (!declareId) warn(`could not find declare_id!(...) in ${LIB_RS}`);
if (tomlIds.length === 0) warn(`could not find a bulkhead program id in ${ANCHOR_TOML}`);

// `Anchor.toml` may legitimately declare the same id per cluster; what matters
// is that the *set* is a single value and that it matches everything else.
const uniqueTomlIds = [...new Set(tomlIds)];
if (uniqueTomlIds.length > 1) {
  warn(
    `Anchor.toml declares more than one bulkhead program id (${uniqueTomlIds.join(", ")}). ` +
      `Every cluster must use the same id or a PDA derived on one cluster will not resolve on another.`,
  );
}

for (const [label, value] of [
  ["IDL address", idlAddress],
  ["declare_id!()", declareId],
  ["Anchor.toml", uniqueTomlIds[0]],
]) {
  if (value && value !== idlAddress) {
    warn(`${label} is ${value} but the IDL says ${idlAddress}`);
  }
}

// A Solana program id is 32 bytes of base58, which is 43 or 44 characters.
if (idlAddress && !/^[1-9A-HJ-NP-Za-km-z]{43,44}$/.test(idlAddress)) {
  warn(`program id ${idlAddress} is not valid base58 of the right length`);
}
if (idlAddress === "11111111111111111111111111111111") {
  warn(`program id is the system program; declare_id! has almost certainly not been set`);
}

// ---------------------------------------------------------------------------
// Interface inventory
// ---------------------------------------------------------------------------

const instructions = (idl.instructions ?? []).map((ix) => ix.name);
const accounts = (idl.accounts ?? []).map((a) => a.name);
const errors = (idl.errors ?? []).map((e) => ({ code: e.code, name: e.name, msg: e.msg }));
const types = (idl.types ?? []).map((t) => t.name);
const events = (idl.events ?? []).map((e) => e.name);

// Every handler exposed through `#[program]` must appear in the IDL with the
// same snake_case name. A handler that silently failed to generate an
// instruction is unreachable, which is exactly the kind of thing that is not
// noticed until a client tries to call it.
const handlerNames = [...lib.matchAll(/^\s*pub fn ([a-z_][a-z0-9_]*)\s*\(/gm)]
  .map((m) => m[1])
  .filter((n) => n !== "entry");

const missingFromIdl = handlerNames.filter((n) => !instructions.includes(n));
const extraInIdl = instructions.filter((n) => !handlerNames.includes(n));
if (missingFromIdl.length > 0) {
  warn(`handlers missing from the IDL: ${missingFromIdl.join(", ")}`);
}
if (extraInIdl.length > 0) {
  warn(`IDL instructions with no matching handler: ${extraInIdl.join(", ")}`);
}

// Error codes must be unique; a duplicate makes a failure ambiguous.
const seen = new Map();
for (const e of errors) {
  if (seen.has(e.code)) {
    warn(`duplicate error code ${e.code}: ${seen.get(e.code)} and ${e.name}`);
  }
  seen.set(e.code, e.name);
}
// Error codes must also be unique by *name*, or a client matching on the name
// can be fooled.
const seenNames = new Map();
for (const e of errors) {
  if (seenNames.has(e.name)) {
    warn(`duplicate error name ${e.name} at codes ${seenNames.get(e.name)} and ${e.code}`);
  }
  seenNames.set(e.name, e.code);
}

// ---------------------------------------------------------------------------

if (process.argv.includes("--json")) {
  console.log(
    JSON.stringify(
      { address: idlAddress, instructions, accounts, errors, types, events, problems },
      null,
      2,
    ),
  );
  process.exit(problems.length === 0 ? 0 : 1);
}

console.log("");
console.log("Bulkhead — interface inventory");
console.log("==============================");
console.log("");
console.log(`  program id        ${idlAddress}`);
console.log(`  declare_id!()     ${declareId}`);
console.log(`  Anchor.toml       ${uniqueTomlIds.join(", ")}`);
console.log(`  IDL spec          ${idl.metadata?.spec ?? "(none)"}`);
console.log("");
console.log(`  instructions      ${instructions.length}`);
for (const name of instructions) console.log(`      ${name}`);
console.log("");
console.log(`  account types     ${accounts.length}`);
console.log(`      ${accounts.join(", ")}`);
console.log("");
console.log(`  serialised types  ${types.length}`);
console.log(`      ${types.join(", ")}`);
console.log("");
console.log(`  events            ${events.length}`);
for (const name of events) console.log(`      ${name}`);
console.log("");
console.log(`  errors            ${errors.length}`);
for (const e of errors) console.log(`      ${String(e.code).padStart(5)}  ${e.name.padEnd(28)} ${e.msg}`);
console.log("");

if (problems.length > 0) {
  console.log("PROBLEMS");
  console.log("--------");
  for (const p of problems) console.log(`  - ${p}`);
  console.log("");
  process.exit(1);
}

console.log("OK — program id agrees across the IDL, declare_id!() and Anchor.toml,");
console.log("     every #[program] handler is reachable, and error codes are unique.");
console.log("");
