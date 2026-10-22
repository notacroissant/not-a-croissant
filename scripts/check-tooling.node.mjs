import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { ESLint } from "eslint";
import { patchedSource, fingerprint } from "./patch-storage-transport.mjs";

const require = createRequire(import.meta.url);
const installed = readFileSync(require.resolve("teeny-request"), "utf8");
const patch = readFileSync(new URL("../patches/teeny-request+11.0.1.patch", import.meta.url), "utf8");

test("the transport patch applies to a clean release and is idempotent", () => {
  const patched = patchedSource(installed, "11.0.1");
  let original = patched;
  for (const hunk of patch.split(/^@@.*@@.*\n/m).slice(1).reverse()) {
    const lines = hunk.split("\n").filter(Boolean);
    const before = lines.filter(line => line[0] !== "+").map(line => line.slice(1)).join("\n") + "\n";
    const after = lines.filter(line => line[0] !== "-").map(line => line.slice(1)).join("\n") + "\n";
    original = original.replace(after, () => before);
  }
  assert.notEqual(original, patched);
  assert.equal(patchedSource(original, "11.0.1"), patched);
  assert.equal(patchedSource(patched, "11.0.1"), patched);
});
test("unknown transport versions and modified upstream code stop installation", () => {
  assert.throws(() => patchedSource(installed, "11.0.2"), /version changed/);
  assert.throws(() => patchedSource(installed + "\n", fingerprint.version), /source changed/);
});
test("the braces-free glob replacement resolves Next roots and enforces page links", async () => {
  const { getRootDirs } = require("@next/eslint-plugin-next/dist/utils/get-root-dirs");
  const root = mkdtempSync(join(tmpdir(), "nac-lint-"));
  try {
    mkdirSync(join(root, "apps", "store"), { recursive: true });
    mkdirSync(join(root, "apps", "admin"));
    writeFileSync(join(root, "apps", "notes.txt"), "fixture");
    const context = { cwd: root, settings: { next: { rootDir: `${root}/apps/*` } } };
    assert.deepEqual(getRootDirs(context).map(directory => resolve(directory)).sort(), [join(root, "apps", "admin"), join(root, "apps", "store")]);
    assert.deepEqual(getRootDirs({ cwd: root, settings: {} }), [root]);
    const pages = join(root, "apps", "store", "pages");
    mkdirSync(pages);
    writeFileSync(join(pages, "checkout.jsx"), "export default function Checkout() { return null; }");
    const lint = new ESLint({
      cwd: root, overrideConfigFile: true,
      overrideConfig: [{
        files: ["**/*.jsx"],
        languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { "@next/next": require("@next/eslint-plugin-next") },
        settings: context.settings,
        rules: { "@next/next/no-html-link-for-pages": "error" },
      }],
    });
    const [result] = await lint.lintText('export default function Home() { return <a href="/checkout">Checkout</a>; }', { filePath: join(pages, "index.jsx") });
    assert.equal(result.errorCount, 1);
    assert.equal(result.messages[0].ruleId, "@next/next/no-html-link-for-pages");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
