// Authority: no dedicated compiler-lib contract in atto-spec/atto-platform-conformance/
// atto-common-source (atto-spec/conformance/compiler-stage-matrix-v1.md is advisory and
// covers compiler repos, not this extension); pins the extension's own lib/ contract.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import test from "node:test";

// Unit coverage for the untrusted-compiler-output and preview-scan lib
// modules. The other test files cover snippets and the TextMate grammar;
// nothing exercised these pure parsers directly before.
const require=createRequire(import.meta.url);
const {parseCompilerOutputRecords}=require("../lib/compiler-output.js");
const {matchesCompilerDiagnosticPath}=require("../lib/diagnostic-path.js");
const {KEYWORDS,RUNTIME_GLOBALS,scanOreslang}=require("../lib/scan-target-preview.js");

test("machine JSON v1 diagnostics are normalized with derived end positions",()=>{
  const records=parseCompilerOutputRecords(JSON.stringify({
    version:1,
    diagnostics:[
      {path:"src/a.atto",line:2,column:3,message:"  bad token  ",severity:"WARNING"},
      {line:1,column:1,message:"unlocated legacy record"}
    ]
  }));
  assert.equal(records.length,2);
  assert.deepEqual(records[0],{
    path:"src/a.atto",line:2,column:3,endLine:2,endColumn:4,
    severity:"warning",message:"bad token"
  });
  // Omitted origin stays unlocated (null path), never fabricated.
  assert.equal(records[1].path,null);
});

test("machine JSON rejects malformed ranges instead of defaulting them",()=>{
  // Explicit scalar range is malformed, not absent.
  assert.deepEqual(parseCompilerOutputRecords(JSON.stringify({
    version:1,diagnostics:[{range:7,line:1,column:1,message:"x"}]
  })),[]);
  // Zero, negative, float and oversized coordinates are rejected.
  for(const bad of [0,-1,1.5,10000001]){
    const records=parseCompilerOutputRecords(JSON.stringify({
      version:1,diagnostics:[{line:bad,column:1,message:"x"}]
    }));
    assert.deepEqual(records,[],"coordinate "+bad);
  }
  // Empty message is not a diagnostic.
  assert.deepEqual(parseCompilerOutputRecords(JSON.stringify({
    version:1,diagnostics:[{line:1,column:1,message:"   "}]
  })),[]);
});

test("wrong machine-JSON version or non-array diagnostics yield empty, not legacy parse",()=>{
  assert.deepEqual(parseCompilerOutputRecords(JSON.stringify({version:2,diagnostics:[]})),[]);
  assert.deepEqual(parseCompilerOutputRecords('{"version":1,"diagnostics":{}}'),[]);
  // Malformed versioned JSON is never re-parsed as untrusted legacy stderr.
  assert.deepEqual(parseCompilerOutputRecords('{"version":1,"diagnostics":[{"line":1'),[]);
  // Plain garbage stays empty (no records either way).
  assert.deepEqual(parseCompilerOutputRecords(""),[]);
  assert.deepEqual(parseCompilerOutputRecords("nothing here"),[]);
});

test("legacy stderr parser binds Oreslang and generic path-qualified lines",()=>{
  const records=parseCompilerOutputRecords([
    "Oreslang error at 3:5: expected end",
    "Oreslang lexer error at 9:12: stray token",
    "src/b.atto:4:7: warning[dep001]: unused import",
    "C:\\work\\c.atto:2:1: error: boom",
    "unrelated prose line"
  ].join("\n"));
  assert.equal(records.length,4);
  assert.deepEqual(
    records.slice(0,2).map(r=>[r.path,r.line,r.column,r.severity,r.message]),
    [[null,3,5,"error","expected end"],[null,9,12,"error","stray token"]]);
  assert.equal(records[2].path,"src/b.atto");
  assert.equal(records[2].severity,"warning");
  assert.equal(records[2].message,"unused import");
  // Windows drive paths survive as origin paths.
  assert.equal(records[3].path,"C:\\work\\c.atto");
});

test("diagnostic path matching enforces file ownership boundary",()=>{
  const cwd="/work/proj";
  const active="/work/proj/src/main.atto";
  // Unlocated legacy records attach to the active file.
  assert.equal(matchesCompilerDiagnosticPath(null,active,cwd),true);
  // Relative and absolute reported paths for the active file match.
  assert.equal(matchesCompilerDiagnosticPath("src/main.atto",active,cwd),true);
  assert.equal(matchesCompilerDiagnosticPath(active,active,cwd),true);
  // A foreign file's diagnostic never attaches.
  assert.equal(matchesCompilerDiagnosticPath("src/other.atto",active,cwd),false);
  // Malformed active context fails closed even for unlocated records.
  assert.equal(matchesCompilerDiagnosticPath(null,"relative.atto",cwd),false);
  assert.equal(matchesCompilerDiagnosticPath(null,active,"not-absolute"),false);
});

test("preview scanner tokenizes keywords, runtime globals and compound keywords",()=>{
  const {tokens,diagnostics}=scanOreslang(
    "define critical-read end\nrecover defer throw raise nb-select // trailing comment");
  assert.deepEqual(diagnostics,[]);
  const kinds=tokens.map(t=>t.kind+" "+t.value);
  assert.ok(kinds.includes("keyword define"));
  assert.ok(kinds.includes("keyword critical-read"),"hyphenated compound keyword");
  assert.ok(kinds.includes("keyword nb-select"));
  assert.ok(kinds.includes("runtimeGlobal recover"));
  assert.ok(kinds.includes("runtimeGlobal defer"));
  assert.ok(kinds.includes("runtimeGlobal raise"));
  assert.ok(kinds.includes("keyword end"));
  // Compound keyword membership matches the scanner contract.
  assert.ok(KEYWORDS.has("define"));
  assert.ok(RUNTIME_GLOBALS.has("throw"));
});

test("preview scanner reports delimiter and literal problems without throwing",()=>{
  const mismatched=scanOreslang("fn( x ] {}");
  assert.ok(mismatched.diagnostics.some(d=>/Mismatched delimiter/.test(d.message)));
  assert.ok(mismatched.diagnostics.some(d=>/Unclosed delimiter/.test(d.message)));
  const unclosedString=scanOreslang('let s = "oops');
  assert.ok(unclosedString.diagnostics.some(d=>/Unterminated string literal/.test(d.message)));
  const unclosedTemplate=scanOreslang("let t = `oops");
  assert.ok(unclosedTemplate.diagnostics.some(d=>/Unterminated template literal/.test(d.message)));
  const unclosedComment=scanOreslang("/* never closed");
  assert.ok(unclosedComment.diagnostics.some(d=>/Unterminated block comment/.test(d.message)));
  // Every diagnostic keeps a sane, ordered span.
  for(const d of [...mismatched.diagnostics,...unclosedString.diagnostics]){
    assert.ok(d.end>d.start,"end must exceed start");
    assert.ok(d.start>=0);
  }
});

test("preview scanner skips comment, string and template bodies",()=>{
  const {tokens,diagnostics}=scanOreslang(
    '/* define inside comment */ let s = "define inside string" /* nested /* ok */ */');
  assert.deepEqual(diagnostics,[]);
  // "define" inside comments/strings must not become a keyword token.
  assert.ok(!tokens.some(t=>t.value==="define"&&t.kind==="keyword"));
});