import { validateSentinelDiagnostic } from "./sentinel_diagnostics.mjs";

const MAX_BYTES = 2048;
const WINDOW_S = 3600;
const MAX_PER_HOUR = 12;
const MAX_EVENT_AGE_S = 7 * 86400;

export const SENTINEL_RECEIPT_SQL = `
INSERT OR IGNORE INTO sentinel_diagnostic_inbox
  (installation, event_hash, received_at, payload)
SELECT a.installation, ?1, ?2, ?3
FROM sentinel_diagnostic_grants a
WHERE a.token_sha256 = ?4 AND a.installation = ?5
  AND a.consented_at IS NOT NULL AND a.consented_at <= ?2
  AND a.revoked_at IS NULL AND a.expires_at > ?2
  AND (SELECT COUNT(*) FROM sentinel_diagnostic_inbox i
    WHERE i.installation = a.installation AND i.received_at > ?6) < ?7
`;

const GRANT_SQL = `
SELECT installation FROM sentinel_diagnostic_grants
WHERE token_sha256 = ?1 AND consented_at IS NOT NULL
  AND consented_at <= ?2 AND revoked_at IS NULL AND expires_at > ?2
`;

const ACK_SQL = `
SELECT i.event_hash FROM sentinel_diagnostic_inbox i
JOIN sentinel_diagnostic_grants a ON a.installation = i.installation
WHERE i.installation = ?1 AND i.event_hash = ?2 AND a.token_sha256 = ?3
  AND a.consented_at IS NOT NULL AND a.consented_at <= ?4
  AND a.revoked_at IS NULL AND a.expires_at > ?4
`;

function result(status, body) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function hash(value) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(b, n => n.toString(16).padStart(2, "0")).join("");
}

async function readBounded(request) {
  if (!request.body) throw new TypeError("empty");
  const reader = request.body.getReader();
  const out = new Uint8Array(MAX_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > MAX_BYTES) {
        await reader.cancel();
        throw new RangeError("large");
      }
      out.set(value, length);
      length += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(out.subarray(0, length)));
}

/** Dedicated private D1 intake for Sentinel. Not mounted in the production Worker. */
export async function receiveSentinelDiagnostic(request, db, nowS = Math.floor(Date.now()/1000)) {
  if (request.method !== "POST") return result(405, { error: "method_not_allowed" });
  if (!db) return result(503, { error: "diagnostics_unavailable" });
  const auth = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get("Authorization") ?? "");
  if (!auth) return result(403, { error: "not_enrolled" });

  try {
    const credential = await hash(auth[1]);
    const grant = await db.prepare(GRANT_SQL).bind(credential, nowS).first();
    if (!grant) return result(403, { error: "not_enrolled" });
    if ((request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase() !== "application/json") {
      return result(415, { error: "unsupported_content" });
    }
    let event;
    try {
      event = validateSentinelDiagnostic(await readBounded(request));
    } catch (e) {
      return e instanceof RangeError ? result(413, { error: "too_large" }) : result(400, { error: "invalid_event" });
    }
    if (event.instance !== grant.installation) return result(403, { error: "not_enrolled" });
    const recorded = Date.parse(event.timestamp) / 1000;
    if (recorded > nowS + 300 || recorded < nowS - MAX_EVENT_AGE_S) return result(400, { error: "invalid_timestamp" });
    const canonical = JSON.stringify(event);
    const digest = await hash(canonical);
    await db.prepare(SENTINEL_RECEIPT_SQL)
      .bind(digest, nowS, canonical, credential, event.instance, nowS - WINDOW_S, MAX_PER_HOUR).run();
    const recordedRow = await db.prepare(ACK_SQL).bind(event.instance, digest, credential, nowS).first();
    if (recordedRow) return result(202, { receipt: digest });
    const stillEnrolled = await db.prepare(GRANT_SQL).bind(credential, nowS).first();
    return stillEnrolled ? result(429, { error: "rate_limited" }) : result(403, { error: "not_enrolled" });
  } catch {
    return result(503, { error: "diagnostics_unavailable" });
  }
}
