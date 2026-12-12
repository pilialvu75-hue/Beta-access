import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { handleSentinelDiagnosticsRoute } from "../src/sentinel_diagnostics_route.mjs";

const url = "https://example.test/api/ram-sentinel/v1/diagnostics";
const closed = { SENTINEL_DIAGNOSTICS_ENABLED: "false" };
const open = { SENTINEL_DIAGNOSTICS_ENABLED: "true" };
const get = () => new Request(url);

test("route is absent by default without touching storage", async () => {
  const never = { get prepare() { throw new Error("storage touched"); } };
  for (const env of [{}, closed, { SENTINEL_DIAGNOSTICS_ENABLED: true }]) {
    const response = await handleSentinelDiagnosticsRoute(get(), { ...env, SENTINEL_DB: never });
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("separate storage required; original telemetry DB cannot be reused", async () => {
  const never = { get prepare() { throw new Error("storage touched"); } };
  for (const env of [{ DB: never }, { DB: never, SENTINEL_DB: never }]) {
    assert.equal((await handleSentinelDiagnosticsRoute(get(), { ...env, ...open })).status, 503);
  }
  const override = { ...open, DB: never, SENTINEL_DB: { prepare() { throw new Error("unexpected"); } } };
  assert.equal((await handleSentinelDiagnosticsRoute(get(), override)).status, 405);
  const post = new Request(url, { method: "POST", body: "{}" });
  assert.equal((await handleSentinelDiagnosticsRoute(post, override)).status, 403);
});

test("Worker mounts only a dedicated route with checked-in configuration off", async () => {
  const worker = await readFile(new URL("../src/worker.mjs", import.meta.url), "utf8");
  const config = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(worker, /if \(path==="\/api\/ram-sentinel\/v1\/diagnostics"\)\s+return handleSentinelDiagnosticsRoute\(req,env\);/);
  assert.match(worker, /if \(path==="\/api\/v1\/telemetry" && req.method==="POST"\) return telemetry\(req,env\);/);
  assert.match(config, /^SENTINEL_DIAGNOSTICS_ENABLED = "false"$/m);
  assert.doesNotMatch(config, /binding\s*=\s*"SENTINEL_DB"/);
});
