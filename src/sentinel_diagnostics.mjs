/**
 * Closed RAM Sentinel projection for a future, independently authenticated relay.
 * RAM Sentinel contract: Ai-orchestrator-diagnostics draft #8, revision 56f9471.
 * This module performs validation only: no route, D1, fetch, opt-in or auth.
 * Never call it with live input until Sentinel-specific producer binding and
 * affirmative Diagnostics consent have both been validated server-side.
 */
const SCHEMA = "ai-orchestrator.diagnostics.event.v2";
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UTC_MINUTE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:00Z$/;
const REASONS = new Set(["LOW_MEMORY", "JAVA_CRASH", "NATIVE_CRASH", "ANR"]);
const EVENT_KEYS = [
  "schema", "producer", "producer_version", "platform", "instance", "session",
  "timestamp", "event", "severity", "fields",
];

function reject() {
  // Do not interpolate rejected input: it can contain private text or credentials.
  throw new TypeError("Invalid RAM Sentinel diagnostic event");
}

function closedObject(value, fields) {
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype ||
      Reflect.ownKeys(value).length !== fields.length || !fields.every((key) => Object.hasOwn(value, key))) {
    reject();
  }
}

function uuid4(value) {
  return typeof value === "string" && value.length === 36 && UUID4.test(value);
}

function utcMinute(value) {
  if (typeof value !== "string" || value.length !== 20 || !UTC_MINUTE.test(value)) return false;
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) && new Date(epoch).toISOString() === value.replace("Z", ".000Z");
}

function megabytes(value) {
  return Number.isInteger(value) && value >= 0 && value <= 131072;
}

// The input must be a plain, parsed JSON object. The output is a fresh closed projection.
export function validateSentinelDiagnostic(input) {
  closedObject(input, EVENT_KEYS);
  const { schema, producer, producer_version, platform, instance, session, timestamp, event, severity, fields } = input;
  if (schema !== SCHEMA || producer !== "ram_sentinel" || platform !== "android" ||
      typeof producer_version !== "string" || producer_version.length < 1 ||
      producer_version.length > 10 || /[^0-9]/.test(producer_version) ||
      !uuid4(instance) || !uuid4(session) || instance === session || !utcMinute(timestamp)) {
    reject();
  }

  let projected;
  if (event === "RAM_PRESSURE_CRITICAL") {
    closedObject(fields, ["free_mb", "threshold_mb"]);
    if (severity !== "critical" || !megabytes(fields.free_mb) || !megabytes(fields.threshold_mb)) reject();
    projected = { free_mb: fields.free_mb, threshold_mb: fields.threshold_mb };
  } else if (event === "SENTINEL_EXIT") {
    closedObject(fields, ["reason"]);
    if ((severity !== "error" && severity !== "critical") || !REASONS.has(fields.reason)) reject();
    projected = { reason: fields.reason };
  } else {
    reject();
  }
  return { schema, producer, producer_version, platform, instance, session, timestamp, event, severity,
    fields: projected };
}
