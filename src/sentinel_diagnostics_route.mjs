import { receiveSentinelDiagnostic } from "./sentinel_diagnostic_intake.mjs";

const deny = (status, error) => Response.json({ error }, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});

/** Never reuse the WEmulDroid database or archive for Sentinel. */
export async function handleSentinelDiagnosticsRoute(request, env) {
  if (env.SENTINEL_DIAGNOSTICS_ENABLED !== "true") return deny(404, "not_found");
  if (!env.SENTINEL_DB || env.SENTINEL_DB === env.DB || typeof env.SENTINEL_DB.prepare !== "function")
    return deny(503, "diagnostics_unavailable");
  return receiveSentinelDiagnostic(request, env.SENTINEL_DB);
}
