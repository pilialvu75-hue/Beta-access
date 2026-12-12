import assert from "node:assert/strict";
import test from "node:test";
import { validateSentinelDiagnostic } from "../src/sentinel_diagnostics.mjs";

const known = () => ({
  schema: "ai-orchestrator.diagnostics.event.v2",
  producer: "ram_sentinel", producer_version: "100", platform: "android",
  instance: "df69bb36-662a-4c33-846f-71fab692ea45",
  session: "03611984-92f0-4461-a9cd-47978c163f7d",
  timestamp: "2024-02-29T22:04:00Z",
  event: "RAM_PRESSURE_CRITICAL", severity: "critical",
  fields: { free_mb: 0, threshold_mb: 131072 },
});

const deny = (value) => assert.throws(() => validateSentinelDiagnostic(value), {
  name: "TypeError", message: "Invalid RAM Sentinel diagnostic event",
});

test("copies all and only contract fields, with no mutable body aliases", () => {
  const input = known();
  const result = validateSentinelDiagnostic(input);
  assert.deepEqual(result, input);
  assert.notStrictEqual(result, input);
  assert.notStrictEqual(result.fields, input.fields);
  input.fields.free_mb = 5000;
  assert.equal(result.fields.free_mb, 0);
});

test("accepts only closed reasons for Sentinel process exits", () => {
  for (const reason of ["LOW_MEMORY", "JAVA_CRASH", "NATIVE_CRASH", "ANR"]) {
    for (const severity of ["critical", "error"]) {
      const row = { ...known(), severity, event: "SENTINEL_EXIT", fields: { reason } };
      assert.deepEqual(validateSentinelDiagnostic(row), row);
    }
  }
  deny({ ...known(), severity: "warning", event: "SENTINEL_EXIT", fields: { reason: "ANR" } });
  deny({ ...known(), event: "SENTINEL_EXIT", fields: { reason: "ANR: private stack" } });
  deny({ ...known(), event: "SENTINEL_EXIT", fields: { reason: "ANR", free_mb: 10 } });
});

test("rejects foreign producers, events, or platform, and unknown or missing fields", () => {
  for (const edit of [
    { producer: "wemuldroid" }, { schema: "aivexus.sentinel.preview.v1" },
    { platform: "windows" }, { event: "APP_START" }, { severity: "error" },
    { correlation_id: "external-id" }, { run: "track-user" },
    { package_name: "com.example.other" }, { prompts: "Do not upload me" },
    { producer_version: "1.0-forward" }, { producer_version: "12345678901" },
    { producer_version: "1\n" }, { producer_version: 1 },
  ]) deny({ ...known(), ...edit });
  const missing = known();
  delete missing.fields;
  deny(missing);
  deny(null);
  deny([]);
  deny(Object.assign(Object.create({ session: known().session }), { ...known() }));
});

test("accepts independent lowercase UUIDv4 identifiers and real UTC minutes only", () => {
  for (const edit of [
    { session: known().instance }, { instance: known().instance.toUpperCase() },
    { session: "03611984-92f0-1161-a9cd-47978c163f7d" },
    { instance: known().instance + "\n" },
    { timestamp: "2024-02-29T22:04:01Z" }, { timestamp: "2024-02-29T22:04:00+00:00" },
    { timestamp: "2024-02-29T22:04:00.000Z" }, { timestamp: "2025-02-29T22:04:00Z" },
    { timestamp: "2025-11-31T12:00:00Z" }, { timestamp: "2024-02-29T24:00:00Z" },
    { timestamp: "2024-02-29T22:04:00Z\n" },
  ]) deny({ ...known(), ...edit });
});

test("rejects out-of-range numbers, coercion, raw app data and proto lookalikes", () => {
  for (const v of ["512", -1, 0.1, 131073, Infinity, NaN, true, null]) {
    deny({ ...known(), fields: { ...known().fields, free_mb: v } });
    deny({ ...known(), fields: { ...known().fields, threshold_mb: v } });
  }
  for (const f of [
    { ...known().fields, app_name: "ChatGPT" },
    { ...known().fields, stack: "token=do-not-log" },
    JSON.parse('{"free_mb":2,"threshold_mb":3,"__proto__":{}}'),
    { free_mb: 1 },
    [1, 2],
  ]) deny({ ...known(), fields: f });
});
