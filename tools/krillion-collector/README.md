# Krillion post-game collector — v0.7

## Start here

On Windows with Python 3.10+ and Microsoft Edge, extract the ZIP and double-click Start-Windows.cmd. It creates a local virtual environment if needed, installs missing dependencies, asks for a permission reference, then offers three modes. Press Enter for a visible game in a dedicated Edge profile. Play normally and select Surface. Keep the window and terminal open while the collector works. The optional repository field is a local folder containing scripts/import-archive.mjs, not a GitHub URL.

For macOS or Linux, follow Setup below. With Google Chrome installed you may skip the Chromium download. From this folder run:

```sh
python daily.py --watch --channel chrome --rights-reference "your reference"
```

- Watch waits up to one hour for the seven results, then collects automatically. It also works if the results already appear.
- For an already completed game in this same collector profile, replace --watch with --completed. This runs without an open window and exits if no completed review appears within about 30 seconds. Close the dedicated browser first. A scheduler can invoke this command from the extracted folder using the virtual environment's Python. No scheduler is installed. Neither mode plays the game for you.
- Both modes use the New York date and assume one dive per calendar day from Dive 148 on December 10, 2026. If numbering changes or differs in your time zone, check the actual date and use interactive mode below. An existing verified export is reused.
- Append --repo "/path/to/openkrillion.com-service" for a local dry run using Node 24+ and your trusted OpenKrillion checkout. The simulated play date is two days ahead. Nothing is scheduled or published. To retry validation separately run `python prepare.py exports/YYYY-MM-DD.jsonl --repo /path/to/openkrillion.com-service`.
- Run `python stress_test.py /path/to/openkrillion.com-service` for a temporary 97,715-row synthetic dry run. This uses no actual answers or browser session.
- Keep the same working directory between runs. When upgrading from a previous release, keep your private .browser-profile and exports folders in the new working directory with the browser closed. Do not share them.

## Daily runner and local archive

On Windows select 2 in Start-Windows.cmd for completed reviews or 3 for the experimental guest mode described below. For macOS with installed Chrome, use this command from the extracted folder after setup.

```sh
python schedule_daily.py --channel chrome --at 18:00 --rights-reference "your reference"
```

The default time is 6 PM New York (5 PM Chicago). The runner checks for a completed review in the collector profile. Use the visible watch command above to play in that profile. Close the visible window after collection before a scheduled check. For a separate guest attempt, add `--guest-timers` only after reviewing the effects below. Add `--repo PATH` for local importer validation.

Keep the runner open and the computer awake. Ctrl+C stops it. It runs after the chosen time until 11 PM New York, catching up on the current day if started late. Failed runs retry after 30 minutes, up to three attempts per day within that window. Successful dates are skipped. Use `--once` with the runner stopped to force an immediate check. No operating system startup service is installed.

See `exports/schedule.json` for the latest status and `exports/YYYY-MM-DD.log` for output. A successful local collection stores all raw variants in `exports/archive.sqlite3`. Each date is committed as one transaction. An identical replay reuses the date. A changed file for an archived date stops the import. Back up the exports folder before moving or upgrading.

```sh
python archive.py
python archive.py --answer "Chicago"
python archive.py --add exports/YYYY-MM-DD.jsonl
```

These commands list stored dates and counts, find matching spellings and scores across dates, and import a previous raw export with its adjacent manifest. All storage is local. Run `python test_runner_flow.py PATH_TO_OPENKRILLION` for an offline two-pass test with synthetic rows and the real importer.

## Optional unattended guest mode

Only use this mode if your authorization covers automated guest sessions and collection. This can consume the guest profile’s daily attempt and record a zero score. It starts a separate guest dive, lets each prompt expire, selects Descend and Surface, then attempts collection. It never enters answers. Do not sign in to the dedicated .guest-profile. A completed review in that profile is reused. This experimental mode has only been tested with simulated controls. It may stop if a review is unavailable after timeouts.

```sh
python daily.py --guest-timers --channel chrome --rights-reference "your reference"
```

This daily.py command runs once. Use schedule_daily.py for repeated runs. Avoid running near midnight New York time. A large dive can take well over half an hour.

## Verification

The guest browser displayed 97,715 rows with recognized scores across seven complete lists for Dive 148. Those checks were performed separately from the Python collector. No live answers are bundled. The full seven-round live export, Windows launcher and unattended headless browser run have not been verified end to end.

## Interactive mode

After the installation steps below, run this in the extracted folder with your actual permission reference.

```sh
python daily.py --channel chrome --rights-reference "your reference"
```

Use `--channel msedge` for installed Microsoft Edge. Omit the channel to use Playwright's installed Chromium. Installed Chrome and Edge can skip the Chromium download. This uses a dedicated local profile. A game from a different browser profile will not appear here.

Play normally in the window, select Surface, wait for the seven results, then press Enter in the terminal and confirm the dive number. The default date is today in New York. Use `--date YYYY-MM-DD` for a different known date. The review shows a number, so verify the date yourself. No selectors.json is needed. Leave the window open and avoid changing filters or focus during collection.

The collector expands each round, presses End to append more rows, and matches the All count before saving. Large lists can require hundreds of loads and significant browser memory. Rerun with the same date, profile and output directory to reuse completed rounds. An interrupted round starts over. Use a fresh --out directory if the site revises the answers.

Output includes raw JSONL, a checksum manifest and round checkpoints. Distinct spellings stay in the raw data. The separate import copy in exports/openkrillion/<raw SHA-256>/ uses one answer per round and normalized key. It keeps the lower observed score on conflicts and the first spelling on ties. Check the adjacent merges.json report for all collapsed spellings and scores. Unsupported keys stop preparation. The raw file remains untouched. The import-issues.json report in the checkpoint folder describes issues in the original data. Keep exports and the browser profile private.

For a local check from the OpenKrillion repository using Node 24+, substitute the export path and proposed first play date.

```sh
node scripts/import-archive.mjs /path/to/exports/openkrillion/HASH/YYYY-MM-DD.jsonl --start=2027-01-01
```

This is a dry run. No publication, database writes to Turso or scheduling occur. The review layout and list growth were checked in guest Dive 148. A complete live export has not been tested.

The default mode is a local, guided Playwright scraper for the visible answer-review interface after a normally completed Daily Dive. It collects only displayed answers and explicit numeric point values; it does not access private APIs, enter answers, bypass access restrictions, collect other players' personal data, or publish to Turso.

Use only with permission from the site operator covering automated collection and intended reuse. The permission-reference argument records your authorization; it does not establish permission. Do not redistribute today's answer sheet or use it to spoil an active game. Review the publisher's terms and keep source attribution with your exports.

## Setup (Windows / macOS / Linux)

Install Python 3.10 or later, then open a terminal in this directory:

```sh
python -m venv .venv
```

Activate the environment (`.venv\Scripts\activate` on Windows PowerShell, or `source .venv/bin/activate` on macOS/Linux), then run:

```sh
python -m pip install -r requirements.txt
python -m playwright install chromium
```
## Alternative guided setup for other layouts

Run `python setup_review.py` after installation. Complete the Daily Dive in the opened window and open the answer review. Press Enter in the terminal. Click the question, an answer, its numeric points, then a second answer in the same list. Check the sample before typing yes. Escape cancels. The wizard writes selectors.json or selectors.new.json if the first exists. Use --config selectors.new.json for the latter.

Run `python collector.py --date YYYY-MM-DD --rights-reference "your permission record"` with the displayed date and your reference. The same browser profile should retain the completed game. Follow the terminal prompts for all seven rounds.

The wizard is experimental. It expects separate answer and point elements in sibling rows. It handles basic fields only. For grouped scores, pagination, virtual scrolling or automatic round switching, use the configuration details below. Positional selectors can change across rounds. Check each sample and stop on mismatches.


For manual setup, copy `selectors.example.json` to `selectors.json` and configure the CSS selectors to match the real completed game's answer-review panel. The example selectors are illustrative, **not verified against krillion.io**. In Chrome/Chromium, right-click an answer and choose Inspect to identify the repeated answer row and the specific answer and points elements. Use a scope that selects only one active review panel. If a field's data is not visible as text, this prototype cannot collect it.

| Selector | Meaning |
| --- | --- |
| `scope` | Single visible post-game answer-review container |
| `prompt` | Single visible question within the container; null to enter it manually |
| `row` | Repeated answer-row elements inside the review panel |
| `answer` | Single visible answer element within each row |
| `score` | Single visible point-value element within each row, e.g. `85 pts` |
| `tier` | Optional single visible rarity label within each row; null if not displayed |
| `next` | Optional next-page/load-more button within the panel |
| `scroll` | Optional scroll container relative to the panel, or `:scope` for the panel itself |

For grouped rarity sections, set `group` to the nearest section containing the rows and a visible score header, `group_score` to that header’s numeric score selector, and optionally `group_tier` to its rarity label. Set `score` and `tier` to null if those fields are not present per row. Never substitute player counts or percentages for actual points.

## Discover real review selectors

After completing the game normally, use the browser inspector to identify the CSS selector for the answer-review panel. Run:

```sh
python inspect_review.py
```

The inspector opens a persistent local browser. Navigate to the review and enter the panel selector in the terminal. It creates a local `review-selectors.json` with visible element selectors, roles and repetition counts. It does not export answer text, HTML, cookies or network responses. Review this report before sharing it; element IDs and class names may contain unexpected information. Use it to configure `selectors.json`.

## Optional automatic review traversal

Once the live selectors are known, set the following additional fields:

- `round_buttons`: exactly seven visible round tabs in order (page-relative).
- `round_label`: active round label (panel-relative, e.g. `Round 1 of 7`).
- `date_label`: displayed ISO edition date (page-relative).
- `total`: displayed total unique answers (panel-relative, e.g. `1,234 answers`).
- `prompt`: visible question (panel-relative).

Then run:

```sh
python collector.py --date YYYY-MM-DD --rights-reference "your permission reference" --auto-rounds
```

Complete the game manually, navigate to the full unfiltered review and confirm the edition. The collector then clicks each configured tab, checks its displayed date, round and count, collects the visible rows, and asks for final confirmation before export. It stops if a field is missing or ambiguous. If the real site uses a different date/count format, the adapter needs adjustment rather than guessing. This does not automate answering the game or scheduling a daily run.

## Collect a completed daily edition

```sh
python collector.py --date 2026-12-10 --rights-reference "your documented permission reference"
```

The browser opens the official site in a dedicated local profile. Complete the dive normally and navigate to the finished game's review. Return to the terminal and follow the prompts. For each round, open the full list, remove filters, and provide the independently verified number of unique answers (not the visible page count). The collector traverses the configured pagination or scroll container, deduplicates by the existing OpenKrillion normalization rules, verifies explicit point values, and stops on inconsistent scores, missing rows, or incorrect counts. Confirm the displayed question and date before moving on. If a full count cannot be verified, do not guess it. No import-ready output is written unless all seven rounds pass.

The browser profile contains local session state. Never share or commit it. The export folder is also gitignored.

## Output and OpenKrillion compatibility

`exports/YYYY-MM-DD.jsonl` contains rows with `mode`, `game_id`, `round`, `prompt`, `answer`, `tier`, `score`, and `source`, matching the existing OpenKrillion `scripts/import-archive.mjs` schema. An adjacent manifest includes the observed counts, source URL, collection timestamp, permission reference and SHA-256 hash. The existing importer will reject inconsistent normalized tiers. The collector never overwrites an existing export. Hidden aliases are not verified.

To run a **dry-run** import from the OpenKrillion repository, using Node 24+:

```sh
node scripts/import-archive.mjs /path/to/exports/openkrillion/HASH/YYYY-MM-DD.jsonl --start=2027-01-01
```

Publishing and scheduling future dates require separate approval, a future unoccupied date and documented permission. A database import does not automatically expand the current pinned remote archive's catalog or random selection; that integration would require another code change.

## Validation

```sh
python -m unittest -v
```

The automated suite uses synthetic fixtures only, including a Chromium-rendered answer table. To run with an existing Chromium installation, set `TEST_CHROMIUM` to its executable path. Live post-game selectors, full counts and daily unattended scheduling have not yet been verified. Grouped rarity display and pagination are covered by synthetic Chromium tests. This is a guided collector, not an unattended daily bot.
