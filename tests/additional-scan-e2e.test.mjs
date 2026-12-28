// Authority: no dedicated scan contract in the three reference repos; end-to-end check of
// the extension's own lib/scan.js against committed fixtures. See CONFORMANCE-BRIEF.md.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { scanOreslang, KEYWORDS, RUNTIME_GLOBALS } = require("../lib/scan.js");
const { matchesCompilerDiagnosticPath } = require("../lib/diagnostic-path.js");

test("scanOreslang tokenizes keywords, identifiers and numbers", () => {
  const { tokens, diagnostics } = scanOreslang("pub fnc main(): int { val x = 42; return x; }");
  assert.deepEqual(diagnostics, []);
  const keywords = tokens.filter(t => t.kind === "keyword").map(t => t.value);
  assert.deepEqual(keywords, ["pub", "fnc", "val", "return"], JSON.stringify(tokens));
  assert.ok(KEYWORDS.has("fnc") && KEYWORDS.has("pub") && KEYWORDS.has("return"));
  assert.ok(RUNTIME_GLOBALS.has("recover"));
});

test("scanOreslang rejects NUL and unpaired surrogates fail-closed", () => {
  const nul = scanOreslang("val x = 1;\0");
  assert.equal(nul.tokens.length, 0);
  assert.ok(nul.diagnostics.length >= 1);
  const lone = scanOreslang("val x = '\ud800';");
  assert.ok(lone.diagnostics.length >= 1, "unpaired surrogate must be diagnosed");
});

test("scanOreslang throws on non-string input", () => {
  assert.throws(() => scanOreslang(42), TypeError);
  assert.throws(() => scanOreslang(null), TypeError);
});

test("diagnostic paths only match the active file", () => {
  const cwd = "/work/project";
  const active = "/work/project/src/main.atto";
  assert.equal(matchesCompilerDiagnosticPath(active, active, cwd), true);
  assert.equal(matchesCompilerDiagnosticPath("src/main.atto", active, cwd), true);
  assert.equal(matchesCompilerDiagnosticPath("/work/project/src/other.atto", active, cwd), false);
  assert.equal(matchesCompilerDiagnosticPath("../escape.atto", active, cwd), false);
  assert.equal(matchesCompilerDiagnosticPath(null, active, cwd), true, "legacy unlocated");
  assert.equal(matchesCompilerDiagnosticPath(active, "relative.atto", cwd), false);
  assert.equal(matchesCompilerDiagnosticPath(active, active, "relative"), false);
});
