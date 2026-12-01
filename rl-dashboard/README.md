# Rocket League Performance Studio

A local-first Rocket League analytics dashboard and live match recorder. On every launch, sign in with your Epic Games account to pull your recent match history, local replays, and interactive teammate synergy analytics.

## Features

- **Unskippable Epic Onboarding**: Appears on every new run and explains step-by-step how to obtain and paste your Epic authorization code—no manual config files or account ID editing required.
- **Overview & Match History**: KPIs (win rate, goals/game, saves/game, shooting %), match trend charts with 5-game rolling average, recent form streak, and full clickable match scoreboards with goal timelines.
- **With Teammate ("How do I do with XYZ teammate?")**: Automatically lists all teammates you have played with recently (sorted by recency) with a dropdown and quick-pick pills. Includes:
  - **Overview**: Duo win/loss record, one-goal record, scoring/finishing edges, side-by-side timeline, contribution shares, score distribution box plots, and peak/split game reviews.
  - **Duo Lab (10 Lenses)**: Quiet-partner coverage, both-score win rates, point-balance outcomes, post-loss rebounds, session rhythm warm-up, paired-score correlation, top-20% goal concentration, shot-volume/finishing decomposition, one-goal pressure, and defensive safety-net output.
  - **Match Log**: Every shared scoreboard in the selected period and matchup filter.
- **Progress, Analytics & Maps**: Recent vs. previous window comparisons, goal involvement & one-goal rings, and per-map breakdowns.
- **Background Live Capture**: Automatically configures Rocket League's official read-only Stats API (`TAStatsAPI.ini`) and records live matches over `ws://127.0.0.1:49124` in the background. All personal data, Epic tokens, and runtime snapshots stay inside `.runtime/` (gitignored) and are Windows DPAPI-encrypted.

## Quick Start

1. **Install Python dependencies** (Python 3.10+):
   ```bash
   pip install -r requirements.txt
   ```
2. **Start the dashboard**:
   Double-click `start.cmd` (or run `python -m tools.launch`).
   The local server opens at `http://127.0.0.1:8770/`.
3. **Complete onboarding**:
   - Make sure Rocket League is closed (and has been launched at least once on your PC).
   - Follow the on-screen link to sign in to Epic Games and copy either the `authorizationCode` or the full JSON shown in your browser.
   - Paste it into the onboarding form and click **Connect & Load Dashboard**.

> **Note**: Cloud sign-in requires `RocketLeague.exe` to be closed so it never displaces your active in-game login session. Every new launch starts at the onboarding screen.

## Development & Tests

```bash
python -m unittest discover -s tests
node tests/stats.test.cjs
node --check dashboard/dist/stats.js
node --check dashboard/dist/teammates.js
node --check dashboard/dist/app.js
python tools/build_offline.py
```

## Acknowledgments & References

- PsyNet protocol & Epic authentication references: [rlru](https://github.com/rlrml/rlru) and [rlapi](https://github.com/dank/rlapi). This uses Rocket League's authenticated internal cloud API rather than a supported public developer API; game updates may require updated SDK build metadata.
- Official [Rocket League Stats API](https://www.rocketleague.com/en/developer/stats-api) for local live match capture.

*Not affiliated with Epic Games or Psyonix.*
