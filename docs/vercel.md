# Vercel deployment

The frontend stays unchanged. The shared game server runs in one Node.js Vercel Function; Vercel serves static assets directly from its CDN. Turso stores all game progress, reference snapshots, feedback and rate limits using SQLite-compatible SQL. No Cloudflare Worker, D1 binding or R2 bucket is required.

## Deploy

1. Import https://github.com/Aspen325/openkrillion.com-service at https://vercel.com/new. Choose **Other** (no framework). Leave the root directory at the repository root, and use Node.js 24.x. Build/install/output settings are in vercel.json.
2. Create a new **Turso** database through Vercel Storage / Marketplace (https://vercel.com/marketplace/tursocloud) and connect it to the project. It supplies TURSO_DATABASE_URL and TURSO_AUTH_TOKEN. Use a fresh database, with a separate one for Preview if enabled. Do not put tokens in GitHub or public environment variables.
3. Redeploy after the database is connected. The first database request creates the tables automatically, including the pause column. If you already used this fork on Cloudflare, your old player records are not copied automatically.
4. Visit /api/health; it should return ok:true, database:true, storage:false, storageMode:"database-and-cdn". The false flag means there is no R2 bucket; snapshots are persisted in SQL. Open the homepage and complete a practice dive, reload and review the answers.

## Optional settings

- SITE_URL: your production HTTPS URL (no path). Defaults to Vercel's production URL when available.
- REFERENCE_SYNC: defaults to true; set false for sample-only mode. The first request after New York midnight attempts synchronization, with the same labeled sample fallback as the upstream project. No cron is required.
- ADMIN_TOKEN: optional private token to enable the original authenticated manual sync endpoint.

The default deployment uses the upstream independent sample bank when the reference is unavailable. This does not grant new rights to third-party reference data; review THIRD_PARTY_NOTICES.md and the upstream service's terms before public distribution. The original third-party analytics are not loaded on the Vercel hostname.

## Architecture and trade-offs

- One serverless function for HTML and API routes, with CDN delivery of JS/CSS/fonts/images.
- Stateless HTTPS database adapter uses bound parameters and conditional transactions for atomic scoring. No additional runtime packages; no ephemeral local database.
- Bounded warm-instance puzzle cache and coalesced reference fetches; rate-limit cleanup at most once per minute per warm instance.
- R2 snapshot backup is removed on Vercel (SQL already stores the complete snapshot). The old /media/assets path rewrites to bundled static assets; arbitrary R2 uploads aren't migrated.
- Free plans have quotas. Choose a database region near your Vercel function region. Vercel Hobby is for personal, non-commercial use.

## Validate

Run npm ci, npm test, npm run build and npm run check on Node.js 24. The mock libSQL tests verify transport and transactional behavior without a cloud account. A real Vercel deployment and a connected Turso database are required for final smoke testing.
