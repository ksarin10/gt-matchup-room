# Georgia Tech Matchup Room

A Georgia Tech Football VIP dashboard for exploring the 2026 regular season. Pick a game, switch between Georgia Tech's offense and defense, or choose a position group to highlight the players and see what to watch. Select a player to see available stats and bio details.

## Run locally

From the repository root, run:

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Open [localhost:4173](http://127.0.0.1:4173/). The app uses HTML, CSS, and JavaScript and loads a checked-in data snapshot, so it runs without an API key.

## Data

The 2026 snapshot uses official game books and depth charts for lineups and ESPN for roster and box-score data. The dashboard labels projected lineups and describes the scope of the stats it shows. Run `python3 scripts/build-lineups-2026.py` to regenerate the snapshot. This requires internet access.

The [historical dashboard](historical-dashboard.html) and its original data are included for reference. This project builds on the [Football VIP team repository](https://github.com/pprasanna9/vip-llm-football).
