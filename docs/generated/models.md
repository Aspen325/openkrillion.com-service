# OpenKrillion models and game capabilities

Canonical: https://openkrillion.com/models.md

No generative AI model is available or called by this game. The models.md filename follows the agent documentation convention; this is a trivia game, not an AI generation workspace.

## Available workflows
- Daily seven-prompt trivia
- Practice dives
- Private multiplayer rooms with synchronized rounds and leaderboards
- Puffer Party with public and private rooms, casual and rated matchmaking, and shared hidden fuse
- Six rarity tiers
- Automatic typo correction
- Animated ocean descent
- Synthesized sound effects
- Score and depth report
- Answer review
- Local history and streaks
- Shareable results
- Low-power and colorblind modes

Gameplay language: English. Help and AI questions: English and Chinese.

Answers are validated server-side against prepared entries, with normalization, known aliases and conservative typo correction. Reference answer snapshots may differ from the original game in aliases or subsequent edits. Daily reference synchronization uses public endpoints, caches the snapshot in the SQL database, and falls back to a clearly identified sample practice bank when unavailable.

Private multiplayer dives support 2–12 players with synchronized rounds and leaderboards. Puffer Party is a separate turn-based elimination game with a hidden fuse, up to 16 hosted players, and browser-identity-based ratings. No accounts, themed packs, checkout or cross-device account sync is implemented. Practice does not change the daily score or streak.

Play: https://openkrillion.com/
Pricing: https://openkrillion.com/pricing.md
