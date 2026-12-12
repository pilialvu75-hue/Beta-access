import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { receiveSentinelDiagnostic } from "../src/sentinel_diagnostic_intake.mjs";

const store = new DatabaseSync(":memory:");
store.exec(readFileSync(new URL("../docs/sentinel_private_intake.sql", import.meta.url), "utf8"));
const db = { prepare(sql) {
  const statement = store.prepare(sql);
  return { bind(...args) {
    const params = Object.fromEntries(args.map((value, i) => ["?" + (i + 1), value]));
    return { async first() { return statement.get(params); }, async run() { return statement.run(params); } };
  }};
}};
const events = readFileSync(new URL("./fixtures/sentinel_android_wire.jsonl", import.meta.url), "utf8").trim().split("\n").map(JSON.parse);
const first = events[0];
const time = Date.parse("2026-12-11T17:51:00Z")/1000;
const token = "A".repeat(43); // synthetic only
const digest = createHash("sha256").update(token).digest("hex");
const grant = store.prepare("INSERT INTO sentinel_diagnostic_grants VALUES(?,?,?,?,?)");
grant.run(digest, first.instance, null, time + 86400, null);
const call = (event, credential = token, now = time) => receiveSentinelDiagnostic(
  new Request("https://fixture.invalid/ram-sentinel/v1/diagnostics", {method:"POST",
    headers:{"Authorization": "Bearer " + credential, "Content-Type":"application/json"},
    body: typeof event === "string" ? event : JSON.stringify(event)}),db,now);
const count = ()=>store.prepare("SELECT COUNT(*) AS n FROM sentinel_diagnostic_inbox").get().n;
assert.equal((await call(first,"X".repeat(43))).status,403);
assert.equal((await call(first)).status,403);
assert.equal(count(),0);
store.exec("UPDATE sentinel_diagnostic_grants SET consented_at=1");
assert.equal((await call({...first,raw_log:"must not be received"})).status,400);
assert.equal((await call({...first,instance:first.session,session:first.instance})).status,403);
assert.equal((await call(" ".repeat(2049))).status,413);
assert.equal((await call(first,token,time+8*86400)).status,403);
assert.equal(count(),0);
let receipts=[];
for(const event of events){
  let r=await call(event);
  assert.equal(r.status,202);
  receipts.push((await r.json()).receipt);
}
assert.equal(count(),5);
assert.equal((await (await call(first)).json()).receipt,receipts[0]);
assert.equal(count(),5);
for(let i=1;i<=7;i++)assert.equal((await call({...first,fields:{...first.fields,free_mb:i}})).status,202);
assert.equal(count(),12);
assert.equal((await call({...first,fields:{...first.fields,free_mb:8}})).status,429);
assert.equal((await call(first)).status,202);
assert.equal((await call({...first,fields:{...first.fields,free_mb:8}},token,time+3600)).status,202);
assert.equal(count(),13);
store.exec("UPDATE sentinel_diagnostic_grants SET revoked_at=1");
assert.equal((await call(first)).status,403);
assert.equal(count(),13);
console.log("Pass: real SQLite, five Kotlin events, consent, wrong device, oversized and extra fields, duplicate receipt, quota, expiration and revocation.");
