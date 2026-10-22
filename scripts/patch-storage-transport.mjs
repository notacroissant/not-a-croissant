/** Apply the single reviewed Storage transport patch without package-manager
 * dependencies. Unknown versions or source hashes stop installation, fail closed.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const digest = source => createHash("sha256").update(source).digest("hex");
export const fingerprint = JSON.parse(readFileSync(new URL("../patches/teeny-request-11.0.1.sha256.json", import.meta.url), "utf8"));
const patch = readFileSync(new URL("../patches/teeny-request+11.0.1.patch", import.meta.url), "utf8");

export function patchedSource(source, version) {
  if (version !== fingerprint.version) throw new Error("Storage transport version changed; review the patch before installing.");
  const hash = digest(source);
  if (hash === fingerprint.after) return source;
  if (hash !== fingerprint.before) throw new Error("Storage transport source changed; refusing an unreviewed patch.");
  for (const hunk of patch.split(/^@@.*@@.*\n/m).slice(1)) {
    const lines = hunk.split("\n").filter(line => line !== "");
    if (lines.some(line => ![" ", "+", "-"].includes(line[0]))) throw new Error("Invalid Storage patch format.");
    const before = lines.filter(line => line[0] !== "+").map(line => line.slice(1)).join("\n") + "\n";
    const after = lines.filter(line => line[0] !== "-").map(line => line.slice(1)).join("\n") + "\n";
    if (!source.includes(before) || source.indexOf(before) !== source.lastIndexOf(before)) throw new Error("Storage patch context mismatch.");
    source = source.replace(before, () => after);
  }
  if (digest(source) !== fingerprint.after) throw new Error("Storage patch result did not match the reviewed hash.");
  return source;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = require.resolve("teeny-request");
  const version = require("teeny-request/package.json").version;
  const source = readFileSync(target, "utf8");
  const updated = patchedSource(source, version);
  if (updated !== source) writeFileSync(target, updated);
  console.log(`Storage transport ${version}: reviewed patch verified.`);
}
