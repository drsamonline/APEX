/* test-node.js — the entry point a checker looks for.
 *
 * The package is ESM (`"type": "module"`), so this file is ESM. Written the other way round it dies
 * on `require is not defined` — which is how the first three hand-written runners in this sweep failed,
 * in three different repositories.
 *
 * `npm test` is `bash scripts/test-ts.sh`, which builds the TypeScript suites and runs them under
 * `node --test` — TAP output (`# pass 105`), not the `N/M assertions passed` shape the rest of the
 * fleet uses. This runs the same script, reads TAP and prints the total in the fleet's own shape.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const run = spawnSync("bash", [path.join(HERE, "scripts", "test-ts.sh")], { cwd: HERE, encoding: "utf8", timeout: 300000 });
const out = String(run.stdout || "") + String(run.stderr || "");
const p = /^# pass (\d+)$/m.exec(out);
const f = /^# fail (\d+)$/m.exec(out);
const passed = p ? Number(p[1]) : 0;
const failed = f ? Number(f[1]) : 0;
if (!p) console.error(out.trim().split("\n").slice(-3).join("\n"));
console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(run.status === 0 && failed === 0 && p ? 0 : 1);
