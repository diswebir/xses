# Agent guidance
- Keep the interface Persian-first and tenant-scoped.
- Never include proprietary NEO-PI-R/NEO-PI-3 items, scoring keys, norms, or clinical interpretations without documented license and expert review.
- Treat all assessment text in the demo bank as placeholder content, not validated psychometrics.
- Enforce center_id checks on every tenant-owned query; add tests for cross-tenant access.
- Protect installation/configuration secrets and apply CSRF, secure cookie, audit, retention, and encryption controls before production.
- Verify with `npm install`, `npm start`, then test install, invitation, assessment, and center isolation.
