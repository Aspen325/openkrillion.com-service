# OpenKrillion

**[Play OpenKrillion](https://openkrillion-brown.vercel.app)** · [Report a bug](https://github.com/Aspen325/openkrillion.com-service/issues) · [MIT License](LICENSE)

An independent, open-source rare-answer trivia game. Name an answer that fits each prompt: the rarer your answer, the deeper you dive.

Seven prompts. Three seconds to preview each question, 25 seconds to answer. Six rarity tiers, up to 700 points and a maximum depth of 7,000 metres. Free to play, with no account or subscription required.

## Game modes

| Mode | How it works |
| --- | --- |
| [Daily Dive](https://openkrillion-brown.vercel.app/) | One shared seven-question challenge per day. With [daily sync](docs/daily-sync.md) enabled, the new edition is pending from midnight Eastern until the verified review is ready. Historical practice remains available. Compare your daily results, build a streak and share your score. |
| [Random Dive](https://openkrillion-brown.vercel.app/?edition=random) | Unlimited practice with random historical editions. Choose a specific available edition from the historical picker, or let the game choose. After completing the daily dive, the home screen switches to random practice. |
| [Simultaneous Multiplayer](https://openkrillion-brown.vercel.app/multiplayer.html) | Private rooms for 2–12 players. The host can choose the verified Daily Dive or a random historical puzzle. Everyone answers simultaneously. Rounds end early when everyone has submitted; answers and scores are revealed together, with a synchronized depth leaderboard. |
| [Puffer Party](https://openkrillion-brown.vercel.app/party.html) | Turn-based multiplayer with a shared hidden fuse. Give a valid, unused answer and pass the puffer before it pops. Lose hearts when it pops on you; rare answers can earn extra hearts. Be the last diver standing. |

Practice and multiplayer do not count toward daily statistics.

### Puffer Party

- Public and invite-only rooms, with customizable hosted games for up to 16 players.
- Casual Quick Play with 2-, 3-, 6- or 10-player tables, plus rated matchmaking.
- Default rules: two starting hearts, a hidden 10–30 second fuse, an eight-second minimum after a pass, an extra heart for every 600 rarity points and a maximum of five hearts.
- Hosts can change room visibility, seat count, heart settings and fuse rules before starting.
- Rated matchmaking uses a separate browser-based Elo rating, starting at 1000. Its formulas are independent of the original game.
- In-room chat, automatic reconnect on refresh, rematches, consensual casual auto-rematches and fresh historical decks.
- Animated pixel-art seabed, puffer, divers, heart meters and final placement board.

See [Puffer Party documentation](docs/puffer-party.md) for technical details and validation. Bots are not implemented.

## Features

- Animated ocean descent, multiple depth zones, procedural pixel art and synthesized sound effects.
- Score and depth reports, answer review with search/pagination for archived puzzles, shareable results and a browser-local logbook.
- Dive buddies, unlockable companions and a hidden Easter egg.
- Solo, multiplayer and archive games share server-side answer matching. Exact answers and known aliases take priority. Spelling suggestions check each word and preserve numbers. Uncertain matches and ties prompt a spelling check without revealing an answer or awarding points. Some questions support additional names, such as instrument synonyms or chemical symbols, only for answers listed in that round.
- Daily and practice progress, pause/resume for solo dives and a shared mode navigation interface.
- Responsive desktop, phone and tablet layouts, including iPad landscape keyboard handling and canvas stabilization while typing.
- Low-power and colorblind settings, reduced-motion support, and English/Chinese help. Gameplay prompts remain in English.

## Historical editions and data

The indexed archive contains **137 complete daily editions** from July 16 through November 30, 2026. The incomplete July 30 edition and later popularity-derived entries are excluded. When synchronization is disabled, historical rotation applies. Rotation began December 9, 2026, advancing through the archive in chronological order and cycling when exhausted. Existing saved daily puzzles are preserved.

The archive is sourced from [Microhx/krillion-answers](https://github.com/Microhx/krillion-answers) at a pinned revision. The first edition is bundled server-side; other editions load on demand with bounded caching and validation. Original archive scores are retained, subject to normalization and duplicate handling. Archive availability depends on the external data source.

An independently assembled sample bank is included for local development and reference-sync fallback. The optional live reference synchronization is separate from historical rotation. No player answers are sent to the reference service.

See [data notice](docs/krillion-data-notice.md), [archive configuration and authorized import](docs/authorized-archive.md) and [third-party notices](THIRD_PARTY_NOTICES.md). The operator reports having permission for the active archive; anyone deploying or redistributing a copy must independently ensure they have the necessary rights. Third-party puzzle data is not relicensed by the MIT license.

## Run locally

Requires Node.js 24 or newer and npm. Local sample games do not require a cloud account, API key, AI model or production database.

```sh
git clone https://github.com/Aspen325/openkrillion.com-service.git
cd openkrillion.com-service
npm ci
npm run build
npm run db:local
npm run dev
```

Open **http://localhost:3051**. Wrangler runs the shared game server using local SQLite-backed D1 and R2 emulation. Local state is stored in the ignored `.wrangler/` directory. The zero database ID in `wrangler.jsonc` is a local-development placeholder.

The default local configuration disables reference synchronization and does not enable the historical archive. To test historical modes with authorized archive access, enable `HISTORICAL_ARCHIVE=true` in the local runtime configuration.

## Deployment

### Vercel (current hosting platform)

The frontend is served from Vercel's CDN; HTML and API routes run through a single Node.js function. Turso provides durable SQLite-compatible storage.

1. Import [this repository](https://github.com/Aspen325/openkrillion.com-service) into Vercel, using the **Other** framework preset and the repository root.
2. Connect a Turso database through the Vercel Storage Marketplace, providing `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Use an isolated database for previews.
3. Deploy using the checked-in `vercel.json`. Database tables and schema upgrades are initialized automatically.
4. Verify `/api/health` and complete a practice dive. Check multiplayer and Puffer Party with separate browser sessions before promoting changes.

| Environment variable | Purpose |
| --- | --- |
| `TURSO_DATABASE_URL` | Required database URL |
| `TURSO_AUTH_TOKEN` | Required private database credential |
| `SITE_URL` | Optional canonical HTTPS origin; defaults to the Vercel deployment origin |
| `DAILY_SYNC` | Set to `true` for verified same-day solo and multiplayer editions on the authorized deployment |
| `HISTORICAL_ARCHIVE` | Enabled by default on Vercel; set to `false` to disable new archive selection and rotation |
| `REFERENCE_SYNC` | Enabled by default on Vercel; set to `false` to disable live reference synchronization |
| `ADMIN_TOKEN` | Optional private credential for authenticated manual reference sync |

No Cloudflare account or R2 bucket is required for Vercel. Never commit database tokens, admin credentials or production player records.

See [Vercel deployment guide](docs/vercel.md) for more details. The live project uses a Vercel-assigned domain.

### Cloudflare (alternative)

The original Worker/D1/R2 deployment remains supported.

1. Authenticate with `npx wrangler login`.
2. Create your own D1 database and private R2 bucket.
3. Copy `wrangler.jsonc` to the ignored `wrangler.production.jsonc`. Configure your own Worker name, bindings, database ID, bucket name, domain and `SITE_URL`. Set `LOCAL_DEVELOPMENT=false`.
4. Set `HISTORICAL_ARCHIVE=true` only if archive use is authorized, and configure `REFERENCE_SYNC` as needed. Update branding, canonical URL and analytics configuration for your deployment.
5. Apply all migrations (including archive, multiplayer, Puffer Party and ratings) and deploy:

```sh
npm run db:remote
npm run deploy
```

For optional live reference synchronization, cron schedules `5 4 * * *` and `5 5 * * *` cover New York midnight in both DST seasons. Historical rotation takes precedence for scheduled archive dates. Manual reference sync requires an `ADMIN_TOKEN` secret and an authenticated POST to `/api/admin/sync`; scheduled historical editions cannot be overwritten that way.

Keep R2 private. Only the `assets/` namespace is publicly served via `/media/assets/...`. Reference snapshots and player data must remain private.

## Architecture

```text
Browser (HTML / CSS / ES modules)
  Canvas ocean, Web Audio, game UI
                 |
                 v
Shared server (src/worker.mjs)
  Timing, answer matching, scoring, room state
        |                         |
        v                         v
Vercel function + Turso       Cloudflare Worker + D1/R2
SQL-backed persistence       SQL and private object storage
                 |
                 v
       Pinned historical archive (on demand)
```

The server owns round deadlines, scoring and multiplayer state. The essential `ok_player` cookie is HttpOnly, SameSite=Lax and Secure on HTTPS. Answers are not exposed before the applicable reveal stage; Puffer Party keeps the exact fuse server-side. Multiplayer and party rooms expire after two hours. SQL transactions and versioned state transitions protect against duplicate submissions and concurrent turn updates.

### Repository layout

| Path | Purpose |
| --- | --- |
| `public/` | Frontend, ocean rendering, animations, sound, multiplayer and party interfaces |
| `src/` | Shared server, archive, matching, multiplayer, party rules and persistence |
| `api/index.mjs` | Vercel serverless entry point |
| `migrations/` | Cloudflare D1 schema migrations |
| `scripts/` | Build, validation, browser audits and authorized archive import |
| `tests/` | Automated unit and integration tests |
| `docs/` | Deployment, archive, data attribution and implementation notes |

## Testing and development

```sh
npm test
npm run build
npm run check
```

For browser validation, start the local server first. Install the required Chrome/Playwright browser for your environment.

```sh
npm run test:browser -- http://localhost:3051 output/playwright/audit
npm run test:audio
npm run test:mobile
npm run test:art
npm run test:party-browser -- http://localhost:3051
npm run test:party-browser:isolated
```

The tests cover server scoring, answer matching, archive rotation, deadlines, ownership, multiplayer-related state, party rules and ratings, buddy unlocks, viewport handling and the Vercel database adapter. Browser audits cover solo game flow, responsive layouts, audio, pixel art, and multi-client Puffer Party behavior. Vercel builds run the automated tests, asset build, repository checks and isolated Puffer Party browser acceptance via `npm run verify:preview`.

Use isolated databases or practice mode for audits rather than live daily statistics or public matchmaking. Generated artifacts are stored under ignored `output/`. `render_game_to_text()` exposes readable game state, and `advanceTime(ms)` is available in local development for animation testing.

## Project status and credits

This fork is based on [VulcanEon/openkrillion.com-service](https://github.com/VulcanEon/openkrillion.com-service). It is an independent reconstruction of [Krillion](https://krillion.io), not the official game or its original source code. The game implementation, ocean art, companions and sounds are independently implemented. Animation, art, answer matching and rating formulas may differ from the original; full visual or feature parity is not claimed.

Application code and original assets are MIT licensed; see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for separate font, brand icon and data terms.

Contributions and bug reports are welcome. Please include the game mode, device/browser and reproduction steps when reporting an issue, and never include credentials or private player information.

*README updated December 10, 2026.*
