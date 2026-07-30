#!/usr/bin/env node
/**
 * Supply-chain gate (.AGENT_HARDENING_SPEC.md §7): fail on high/critical
 * advisories reaching production dependencies. Dev-only advisories are
 * reported but never block. An allowlist entry (audit-allowlist.json) must
 * carry a future `expires` ISO date — no expiry means no exemption.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const allowlist = JSON.parse(
  readFileSync(path.join(ROOT, "audit-allowlist.json"), "utf8"),
);

const allowed = (id) => {
  const entry = allowlist.find((e) => String(e.id) === String(id));
  if (!entry?.expires) return false; // missing expiry = silent acceptance = no
  return new Date(entry.expires).getTime() > Date.now();
};

// eslint-disable-next-line sonarjs/no-os-command-from-path -- dev tooling, pnpm comes from the dev's own PATH
const r = spawnSync("pnpm", ["audit", "--prod", "--audit-level", "high", "--json"], {
  cwd: ROOT,
  encoding: "utf8",
});
if (r.error) {
  console.error(`audit: failed to run pnpm audit: ${r.error.message}`);
  process.exit(1);
}

let report;
try {
  report = JSON.parse(r.stdout);
} catch {
  console.error("audit: could not parse pnpm audit output:\n" + r.stdout + r.stderr);
  process.exit(1);
}

const advisories = Object.values(report.advisories ?? {});
const failures = [];
for (const adv of advisories) {
  if (!["high", "critical"].includes(adv.severity)) continue;
  const line = `[${adv.severity}] ${adv.module_name}: ${adv.title} (${adv.github_advisory_id ?? adv.id})`;
  // --prod already scopes the tree, so everything reported here is prod-reaching;
  // dev-only advisories never appear and therefore never block.
  if (allowed(adv.github_advisory_id ?? adv.id)) {
    console.log(`audit: allowlisted (unexpired): ${line}`);
  } else {
    failures.push(line);
  }
}

if (failures.length > 0) {
  console.error("audit: high/critical production advisories:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`audit: OK — ${advisories.length} high+ prod advisories, all clear.`);
