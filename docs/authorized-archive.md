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

The runtime indexes normalized answers and supports pagination/search after completion. Archived editions use exact normalized answer matching, not approximate spelling suggestions. Both single-player and multiplayer use the scheduled edition. Practice mode still uses the day's edition; there is no arbitrary date picker or random mode yet.

No historical content is bundled with this code. Existing sample and reference puzzles are unchanged. No additional Vercel function is required. 
