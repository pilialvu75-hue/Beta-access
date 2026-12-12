# Draft private RAM Sentinel intake

The Worker reserves `/api/ram-sentinel/v1/diagnostics` and returns 404 while the independent feature is off. Checked-in configuration is off and has no `SENTINEL_DB` binding. The route cannot fall back to WEmulDroid storage. The SQL in this folder is not an automatic migration. It has only been run against temporary local SQLite with synthetic incident records generated from Sentinel's Kotlin encoder.

Before protected staging or enabling:
- Provision a separate private binding and an owner-approved enrollment path. Generate a 32-byte random per-installation bearer, store only its hash, require affirmative opt-in, expiry and revocation. Never reuse WEmulDroid or publish incident records to GitHub.
- Expose only the closed fields validated by this receiver. Provide authenticated Diagnostics visibility and delete incidents after the approved retention window; do not activate the table before the purge and access controls exist.
- Connect Android off the RAM sampling loop and clear queued records only after a matching receipt. Verify denial and a complete synthetic flow on the protected staging route before approving live data.
