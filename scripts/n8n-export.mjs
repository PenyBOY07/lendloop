#!/usr/bin/env node
// Exports the LendLoop workflows from the running n8n container back into
// n8n/workflows/, so edits made in the n8n editor end up in git.
//
//   npm run n8n:export
//
// It strips instance-specific fields (project/owner ids, timestamps, version
// ids, scheduler state) so the files import cleanly anywhere, and refuses to
// write anything containing a value from n8n/.env, so a secret pasted into a
// node can't be committed.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FILES = {
  lendloopLoanEvt1: "01-loan-event-notifications.json",
  lendloopOverdue1: "02-daily-overdue-reminders.json",
  lendloopErrorWf1: "03-error-handler.json",
};
const KEEP = ["id", "name", "description", "active", "nodes", "connections", "settings", "pinData", "meta", "tags"];

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

const tmp = mkdtempSync(join(tmpdir(), "lendloop-n8n-"));
try {
  sh("docker", ["compose", "exec", "-T", "n8n", "sh", "-c",
    "rm -rf /tmp/export && mkdir -p /tmp/export && n8n export:workflow --all --separate --output=/tmp/export/"]);
  sh("docker", ["compose", "cp", "n8n:/tmp/export/.", tmp]);

  // Values of the SECRET/KEY entries (URLs in the same file are not secret).
  const secrets = readFileSync("n8n/.env", "utf8")
    .split("\n")
    .filter((line) => /^[A-Z0-9_]*(SECRET|KEY)[A-Z0-9_]*=/.test(line))
    .map((line) => line.slice(line.indexOf("=") + 1).trim())
    .filter(Boolean);

  for (const file of readdirSync(tmp)) {
    const wf = JSON.parse(readFileSync(join(tmp, file), "utf8"));
    const target = FILES[wf.id];
    if (!target) {
      console.warn(`skipped ${wf.id} (${wf.name}): not a LendLoop workflow`);
      continue;
    }
    const clean = Object.fromEntries(KEEP.filter((k) => k in wf).map((k) => [k, wf[k]]));
    const json = JSON.stringify(clean, null, 2) + "\n";
    if (secrets.some((s) => json.includes(s))) {
      throw new Error(`${wf.name} contains a value from n8n/.env. Use $env or an n8n credential instead.`);
    }
    writeFileSync(join("n8n/workflows", target), json);
    console.log(`exported ${target}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
