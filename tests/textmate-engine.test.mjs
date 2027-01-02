import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import path from "node:path";
import {fileURLToPath} from "node:url";
import test from "node:test";

const require=createRequire(import.meta.url);
const {Registry,parseRawGrammar}=require("vscode-textmate");
const {loadWASM,OnigScanner,OnigString}=require("vscode-oniguruma");
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const grammarPath=path.join(root,"syntaxes/atto.tmLanguage.json");
const json=JSON.parse(readFileSync(grammarPath,"utf8"));
const packageJSON=JSON.parse(readFileSync(path.join(root,"package.json"),"utf8"));
const wasm=readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm"));
await loadWASM(wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset+wasm.byteLength));

const registry=new Registry({
  onigLib:Promise.resolve({
    createOnigScanner:sources=>new OnigScanner(sources),
    createOnigString:source=>new OnigString(source)
  }),
  loadGrammar:async scopeName=>scopeName==="source.atto"?
    parseRawGrammar(readFileSync(grammarPath,"utf8"),grammarPath):null
});
const grammar=await registry.loadGrammar("source.atto");
assert.ok(grammar,"TextMate grammar must compile");

function tokensFor(src){
  const tokens=[];let stack=null;let offset=0;
  for(const line of src.split("\n")){
    const r=grammar.tokenizeLine(line,stack);
    for(const t of r.tokens)tokens.push({
      text:line.slice(t.startIndex,t.endIndex),
      start:offset+t.startIndex,
      end:offset+t.endIndex,
      scopes:t.scopes
    });
    stack=r.ruleStack;
    offset+=line.length+1;
  }
  return tokens;
}
function tokenAt(src,needle,from=0){
  const index=src.indexOf(needle,from);
  assert.ok(index>=0,"Expected source to contain "+needle);
  const token=tokensFor(src).find(t=>t.start<=index&&t.end>=index+needle.length);
  assert.ok(token,"Token not found for "+needle);
  return token;
}
function inScope(token,scope){
  assert.ok(token.scopes.some(s=>s===scope||s.startsWith(scope+".")),
    token.text+" should contain "+scope+": "+JSON.stringify(token.scopes));
}
function notKeyword(token){
  assert.ok(!token.scopes.some(s=>s.startsWith("keyword.")),
    token.text+" unexpectedly received keyword scope: "+JSON.stringify(token.scopes));
}

test("registered .atto grammar compiles under vscode-textmate and Oniguruma",()=>{
  assert.equal(json.scopeName,"source.atto");
  assert.equal(packageJSON.contributes.languages[0].id,"atto");
  assert.deepEqual(packageJSON.contributes.languages[0].extensions,[".atto"]);
  assert.equal(packageJSON.contributes.languages[0].aliases.includes("AttoLang"),true);
  assert.equal(packageJSON.contributes.grammars[0].path,"./syntaxes/atto.tmLanguage.json");
});

test("actor and implements receive category scopes, identifiers do not",()=>{
  const src="define actor Worker implements Runnable;";
  inScope(tokenAt(src,"define"),"keyword.declaration");
  inScope(tokenAt(src,"actor"),"keyword.entity");
  inScope(tokenAt(src,"implements"),"keyword.relationship");
  notKeyword(tokenAt(src,"Worker"));notKeyword(tokenAt(src,"Runnable"));
});

test("Java guard and unsafe are scoped while longer spellings are not",()=>{
  const src="guard ready; unsafe; guard_count; unsafe_helper; Guard;";
  inScope(tokenAt(src,"guard"),"keyword.control");
  inScope(tokenAt(src,"unsafe"),"keyword.effect");
  for(const word of ["guard_count","unsafe_helper","Guard"])notKeyword(tokenAt(src,word));
});

test("quoted literals, Symbol literals, and templates mask keywords",()=>{
  const src='// actor implements\n"actor implements" #ready #"guard unsafe" '+
    String.fromCharCode(96)+"actor await"+String.fromCharCode(96);
  inScope(tokenAt(src,"actor"),"comment.line");
  for(const [needle,scope] of [
    ['"actor implements"',"string.quoted.double"],
    ["#ready","constant.other.symbol"],
    ['#"guard unsafe"',"constant.other.symbol.quoted"],
    [String.fromCharCode(96)+"actor await"+String.fromCharCode(96),"string.quoted.template"]
  ]){
    const at=src.indexOf(needle);
    const spans=tokensFor(src).filter(t=>t.start<at+needle.length&&t.end>at);
    assert.ok(spans.length>0,needle);
    assert.ok(spans.every(t=>t.scopes.some(s=>s===scope||s.startsWith(scope+"."))),
      needle+" leaked into nonliteral scopes: "+JSON.stringify(spans));
  }
});

test("nested block comments do not leak keywords or swallow following code",()=>{
  const src="/* outer /* actor */ implements */ actor";
  inScope(tokenAt(src,"implements"),"comment.block");
  const last=tokenAt(src,"actor",src.lastIndexOf("*/")+2);
  inScope(last,"keyword.entity");
  assert.ok(!last.scopes.some(s=>s.startsWith("comment.block")));
});

test("whole-word guards exclude case variants and identifier substrings",()=>{
  const src="actor actor2 actor_thing actorΩ _actor ACTOR";
  inScope(tokenAt(src,"actor"),"keyword.entity");
  for(const word of ["actor2","actor_thing","actorΩ","_actor","ACTOR"])notKeyword(tokenAt(src,word));
});

test("nb-select is a display compound; contextual subtraction is not",()=>{
  const src="nb-select nb-select_more critical-read a-b;";
  inScope(tokenAt(src,"nb-select"),"keyword.concurrency");
  // The legal NB prefix may retain its keyword scope even if the suffix makes
  // this a subtraction expression. It must not be a *single* nb-select token.
  const near=src.indexOf("nb-select_more");
  const nearTokens=tokensFor(src).filter(t=>t.start<near+"nb-select_more".length&&t.end>near);
  assert.ok(nearTokens.length>1);
  assert.ok(!nearTokens.some(t=>t.text==="nb-select"));
  assert.ok(!tokensFor("critical-read").some(t=>t.scopes.some(s=>s.startsWith("keyword.concurrency"))));
  assert.ok(!tokensFor("a-b").some(t=>t.scopes.some(s=>s.startsWith("keyword.concurrency"))));
});

test("operator pipeline and actor pipe are visibly distinct",()=>{
  const src="spawn A() pipe spawn B(); left |> right;";
  inScope(tokenAt(src,"spawn"),"keyword.concurrency");
  notKeyword(tokenAt(src,"pipe"));
  inScope(tokenAt(src,"|>"),"keyword.operator.pipeline");
});

test("TARGET keywords and LLVM-only words are not silently reserved",()=>{
  const src="declare sealed singleton final supervisor state suspend borrow;";
  for(const word of ["declare","sealed","singleton","final","supervisor","state","suspend","borrow"])
    notKeyword(tokenAt(src,word));
});

test("only stop! is reserved; bare stop is an ordinary name",()=>{
  for(const src of ["worker.stop();","let stop = 1;","stop != b;","stop !eq b;"])
    notKeyword(tokenAt(src,"stop"));
  inScope(tokenAt("stop! worker;","stop!"),"keyword.concurrency");
});

test("words, signs and numbers the compiler added are scoped",()=>{
  for(const [src,needle,scope] of [
    ["susp fnc f() {}","susp","keyword.effect"],
    ["pub \u29D6 fnc f() {}","\u29D6","keyword.effect"],
    ["pub \u2202 fnc f() {}","\u2202","keyword.effect"],
    ["ifnot ready then","ifnot","keyword.control"],
    ["unless ready then","unless","keyword.control"],
    ["export class A","export","keyword.declaration"],
    ["a !eq b","!eq","keyword.operator"],
    ["let a = \u00ACb;","\u00AC","keyword.operator"],
    ["let a = 1_000;","1_000","constant.numeric.decimal"],
    ["let a = 1.5e-3;","1.5e-3","constant.numeric.decimal"],
    ["let a = 2i;","2i","constant.numeric.decimal"],
    ["sleep(60ms);","60","constant.numeric.decimal"],
    ["sleep(60ms);","ms","keyword.other.unit"],
    ["sleep(2min);","min","keyword.other.unit"],
    ["let a = 0xFF_00;","0xFF_00","constant.numeric.hex"],
    ["let a = 0o17;","0o17","constant.numeric.octal"],
    ["let a = 0b1010;","0b1010","constant.numeric.binary"]
  ])inScope(tokenAt(src,needle),scope);
  for(const src of ["susp_end","unless2","a !eqx b","a1","x_2"])
    assert.ok(tokensFor(src).every(t=>t.scopes.length===1),src);
});

test("a name after a dot is a member, not a keyword; a range end is not a member",()=>{
  for(const [src,needle] of [["Map.new();","new"],["Map.of();","of"],["self.end();","end"],["use namespace std.actor;","actor"]])
    notKeyword(tokenAt(src,needle));
  inScope(tokenAt("self.end();","self"),"variable.language");
  inScope(tokenAt("1..new","new"),"keyword.operator");
  inScope(tokenAt("end.\nfnc f()","fnc"),"keyword.entity");
});

const T=String.fromCharCode(96);
// Each literal must be a string from its first to its last character, and the code after it must not be.
const literals={
  "raw string with its own quote":['|"say "hi" there"|'],
  "raw string with a backslash before the end":['|"C:\\dir\\"|'],
  "raw string with an odd quote":['|"5" wide"|'],
  "raw string ending in a quote":['|"a""|'],
  "raw string with two pipes":["||'one '| two'||"],
  "raw string over several lines":['|"one "1\n let x = "2\n"|'],
  "pipe template with an apostrophe":["@|don't stop|"],
  "pipe template with slashes":["@|http://x|"],
  "pipe template with escapes":["@|x \\| y \\$ \\\\ z|"],
  "tagged template with quotes and pipes":['@@SQL|select "x | y SQL|'],
  "tagged template with an escaped end":["@@SQL|a SQL\\| b SQL|"],
  "escaped hole":[T+'x \\${ " '+T]
};
for(const [name,[literal]] of Object.entries(literals))test("string literal: "+name,()=>{
  const src="let a = "+literal+";\nlet after = 1;";
  const from=src.indexOf(literal),to=from+literal.length;
  for(const t of tokensFor(src).filter(t=>t.text.trim())){
    const string=t.scopes.some(s=>s.startsWith("string."));
    assert.equal(string,t.start>=from&&t.end<=to,name+": "+JSON.stringify(t));
  }
  inScope(tokenAt(src,"let",to),"keyword.binding");
});

test("holes hold code, including nested templates, quotes, braces and comments",()=>{
  for(const [open,hole,close] of [
    [T,"await f("+T+"y"+T+")",T],[T,'await f("'+T+'")',T],[T,"await f({ a: 1 })",T],
    [T,"await f() /* } "+T+" */",T],[T,T+"${ await x }"+T,T],
    ["@|",'await f("|", @|y|)',"|"],["@@T|",'await f("T|")',"T|"]
  ]){
    const src="let a = "+open+"x ${ "+hole+" } z"+close+";\nlet after = 1;";
    const token=tokenAt(src,"await");
    inScope(token,"keyword.concurrency");inScope(token,"meta.template.expression");
    inScope(tokenAt(src," z"),"string.quoted.template");
    const after=tokenAt(src,"let",5);
    assert.deepEqual(after.scopes,["source.atto","keyword.binding.atto"],src);
  }
});

test("a raw string starts only where the compiler allows one",()=>{
  for(const before of ["=",":=","return","(",","])for(const gap of [" ","\n  "," // note\n  "," /* c */ "]){
    const src="x "+before+gap+'|"say "hi" x"|;';
    assert.ok(tokensFor(src).some(t=>t.scopes.includes("string.quoted.raw.atto")),JSON.stringify(src));
  }
  for(const src of ['x = y |"a"|"b";','x == |"a"|"b";','a |> f("b");','x = (e | f);'])
    assert.ok(!tokensFor(src).some(t=>t.scopes.includes("string.quoted.raw.atto")),src);
});

test("modern mtd receiver declarations and pure functions have lexical scopes",()=>{
  const src="pure fnc apply(int x): int { return x; }\ndefine class Counter as\n  mtd inc(self): int { return 1; }\nend";
  inScope(tokenAt(src,"pure"),"keyword.effect");
  inScope(tokenAt(src,"fnc"),"keyword.entity");
  inScope(tokenAt(src,"mtd"),"keyword.entity");
  inScope(tokenAt(src,"self"),"variable.language");
});

test("mtd and pure highlighting is whole-word and masked inside literals",()=>{
  const src='mtd mtd_helper _mtd pure pure2 pure_value PURE "#pure mtd" // mtd pure';
  // mtd is contextual: an identifier outside a callable header is not a keyword.
  notKeyword(tokenAt(src,"mtd"));
  inScope(tokenAt("mtd mtd_helper()", "mtd"),"keyword.entity");
  inScope(tokenAt(src,"pure"),"keyword.effect");
  for(const ident of ["mtd_helper","_mtd","pure2","pure_value","PURE"])
    notKeyword(tokenAt(src,ident));
  inScope(tokenAt(src,"#pure mtd"),"string.quoted.double");
  inScope(tokenAt(src,"mtd",src.indexOf("//")),"comment.line");
  inScope(tokenAt(src,"pure",src.indexOf("//")),"comment.line");
});
