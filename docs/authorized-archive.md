# Authorized archive import

This generic importer accepts a local, permission-cleared newline-delimited JSON file, optionally gzip-compressed. It does not download or redistribute any third-party archive. Do not use a dataset whose terms prohibit the proposed use.

Rows must contain mode: "daily", game_id (ISO date), round (1–7), prompt, answer, tier, score, and source: "official". Rows from other modes and popularity-derived rows are skipped. A separate review is needed for estimated tiers. Each included date must have seven complete rounds. Identical normalized spellings are deduplicated; conflicting scores stop the import rather than assigning a guessed rarity.

Node 24+ dry run:

```sh
node scripts/import-archive.mjs authorized.jsonl.gz --start=2027-01-01
```

After obtaining documented reuse permission and checking database quotas, set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN securely in the shell and run:

```sh
node scripts/import-archive.mjs authorized.jsonl.gz --start=2027-01-01 --publish --rights-reference="your documented permission reference" --attribution="approved source credit"
```

The start date must be in the future. Each historical edition is scheduled for one future day. No existing saved puzzle is overwritten. Keep the actual permission record and all required notices separately; the CLI flag is an operator attestation, not a license check. The importer stages data on local disk, publishes in batches, verifies row counts and publishes a day's metadata only after all of its answers are present. Interrupted imports can resume with the identical file and schedule; they may leave unreferenced staged answers. Check costs and free-plan limits before large imports.

The runtime indexes normalized answers and supports pagination/search after completion. Archived editions use the shared answer matcher with normalized exact matches, question-specific aliases and spelling suggestions. Both single-player and multiplayer use the scheduled edition. Practice mode still uses the day's edition; there is no arbitrary date picker or random mode yet.

No historical content is bundled with this code. Existing sample and reference puzzles are unchanged. No additional Vercel function is required. 

## Active historical archive

With the operator's reported permission, the complete original-score daily editions from July 16 through November 30, 2026 are now linked at the pinned dataset revision. One incomplete edition (July 30) and four popularity-only dates are excluded. The first edition is bundled server-side; the other editions load metadata and individual answer files on demand, with bounded memory caching. No bulk database import or new subscription is required. Daily rotation begins December 9, 2026; existing saved daily puzzles are preserved. Practice and multiplayer offer an edition selector. Source notice: [krillion-data-notice.md](krillion-data-notice.md). Original score data is retained; if distinct spellings normalize to one key with different scores, the lower score is awarded. Spelling suggestions and retry hints use the same rules as live games. The data provider remains an external dependency for the remote editions. Set HISTORICAL_ARCHIVE=false to disable new archive selection/rotation.
