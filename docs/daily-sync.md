# Daily Dive synchronization

The operator confirmed permission on December 13, 2026 for recurring automated guest dives, private retention of completed reviews and same-day use on OpenKrillion. This permission applies to this deployment. A fork needs its own permission.

## Schedule and deployment

The Daily Dive sync workflow checks main at minutes 07, 17 and 37 of every UTC hour. Both winter and summer resets are covered. A lightweight check compares the published date and seven prompts with today's America/New_York date before installing Chromium. Only a missing edition needs collection. The private publisher checks the database again and caps guest starts at three per source date. GitHub serializes the runs. The first deployment can also run on a main push that changes this workflow with the exact activation commit message in its job condition. Manual dispatch on main verifies a published edition again. Do not install the alternate systemd timer.

The production Vercel project needs its existing TURSO_DATABASE_URL and TURSO_AUTH_TOKEN, the system commit SHA, and DAILY_SYNC=true. Keep HISTORICAL_ARCHIVE enabled. No Turso secret belongs in Actions. The runner obtains short-lived GitHub OIDC tokens for the fixed production sync URL. The endpoint checks GitHub's signature, issuer, audience, expiry, repository and owner IDs, exact workflow, event, main ref, hosted runner and deployed Git SHA. Update both audience constants together if the domain changes. Preview deployments reject ingestion.

## Publication

1. The runner checks today's private cache and claims at most three guest attempts per New York date. A complete export is reused. A runner lost before cache persistence may require a new guest game.
2. The existing collector waits for a completed review and checks each displayed list. The runner sends the gzipped raw JSONL and manifests over HTTPS. No answer files or browser profiles are uploaded to Actions storage. Keep the compressed request below Vercel's function payload limit. An oversized upload fails closed.
3. The server reconstructs the prepared export, verifies both hashes and all seven counts, and persists the compressed raw export in private Turso chunks. It checks the official date, dive number, next reset and each prompt against the source API before staging normalized answers. Duplicate keys keep the lowest score, with first spelling on ties.
4. The publisher reads back every key, answer, tier and score before inserting an immutable live:YYYY-MM-DD puzzle. Repeating a partial import fills missing rows. A conflicting publication fails. Legacy date keys and room snapshots remain independent. The future-only archive importer is unchanged.

## Operations

Check the Actions summary and /api/today for matching date, originalDate, dayNumber, verifiedDaily and seven prompts. While pending, use historical practice. A failed publish can be retried using Run workflow on main. Check database quotas and scheduled workflow activity regularly. The private export cache and edition data persist in Turso. Do not remove editions referenced by sessions. To stop collection, disable Daily Dive sync in Actions. To return to historical rotation set DAILY_SYNC=false and redeploy. Existing live session IDs still resolve.

Run npm test and npm run verify:preview for isolated checks. The live acceptance script in tools/krillion-collector/validate_guest.py with --isolated starts a guest game and uses temporary SQLite. Only run it with authorization.
