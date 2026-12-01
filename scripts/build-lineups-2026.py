"""Build the static 2026 matchup data from official game books and ESPN rosters."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import gzip
from html import unescape
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import unicodedata
from urllib.error import URLError
from urllib.parse import urljoin
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/college-football"
STAT_FIELDS = {
    "passing": {"YDS": ("Passing yards", "pass yds"), "TD": ("Passing touchdowns", ""), "INT": ("Interceptions thrown", "")},
    "rushing": {"YDS": ("Rushing yards", "rush yds"), "CAR": ("Carries", ""), "TD": ("Rushing touchdowns", "")},
    "receiving": {"YDS": ("Receiving yards", "rec yds"), "REC": ("Receptions", ""), "TD": ("Receiving touchdowns", "")},
    "defensive": {"TOT": ("Total tackles", "tackles"), "SOLO": ("Solo tackles", ""),
                  "SACKS": ("Sacks", ""), "TFL": ("Tackles for loss", ""), "PD": ("Passes defended", "")},
    "interceptions": {"INT": ("Interceptions", "")},
}
BOX_SCORES = {
    "401856776": "https://cubuffs.com/sports/football/stats/2026/georgia-tech/boxscore/17941",
    "401856681": "https://utsports.com/sports/football/stats/2026/georgia-tech/boxscore/29976",
    "401858228": "https://mercerbears.com/sports/football/stats/2026/georgia-tech/boxscore/18761",
    "401858255": "https://goduke.com/sports/football/stats/2026/georgia-tech/boxscore/24826",
    "401858273": "https://bceagles.com/sports/football/stats/2026/georgia-tech/boxscore/26784",
    "401858281": "https://pittsburghpanthers.com/sports/football/stats/2026/georgia-tech/boxscore/15195",
    "401858287": "https://gocards.com/sports/football/stats/2026/georgia-tech/boxscore/26206",
    "401858310": "https://godeacs.com/sports/football/stats/2026/georgia-tech/boxscore/14642",
}
OFFICIAL_PORTRAITS = {
    "Daiquan White": "https://ramblinwreck.com/sports/m-footbl/roster/player/daiquan-white",
    "Zachary Tobe": "https://ramblinwreck.com/sports/m-footbl/roster/player/zachary-tobe",
    "Jordan Walker": "https://ramblinwreck.com/sports/m-footbl/roster/player/jordan-walker",
    "Sacovie White-Helton": "https://georgiadogs.com/sports/football/roster/sacovie-whitehelton/10611",
    "Raylen Wilson": "https://georgiadogs.com/sports/football/roster/raylen-wilson/10702",
    "Gunner Stockton": "https://georgiadogs.com/sports/football/roster/gunner-stockton/10603",
    "Gideon Lampron": "https://cubuffs.com/sports/football/roster/gideon-espn-lampron/18301",
}
OPPONENT_ROSTERS = {
    "GT": "https://ramblinwreck.com/sports/m-footbl/roster",
    "UGA": "https://georgiadogs.com/sports/football/roster",
    "DUKE": "https://goduke.com/sports/football/roster",
    "COLO": "https://cubuffs.com/sports/football/roster",
    "TENN": "https://utsports.com/sports/football/roster",
    "MER": "https://mercerbears.com/sports/football/roster",
    "STAN": "https://gostanford.com/sports/football/roster",
    "VT": "https://hokiesports.com/sports/football/roster",
    "BC": "https://bceagles.com/sports/football/roster",
    "PITT": "https://pittsburghpanthers.com/sports/football/roster",
    "LOU": "https://gocards.com/sports/football/roster",
    "CLEM": "https://clemsontigers.com/sports/football/roster",
    "WAKE": "https://godeacs.com/sports/football/roster",
}


def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as response:
        content = response.read()
        if content.startswith(b"\x1f\x8b"):
            content = gzip.decompress(content)
        return content.decode("utf-8")


def api(path):
    return json.loads(fetch(f"{ESPN}/{path}"))


class StarterTables(HTMLParser):
    def __init__(self, markup):
        super().__init__()
        self.tables = []
        self.table = None
        self.row = None
        self.cell = None
        self.feed(markup)

    def handle_starttag(self, tag, attributes):
        if tag == "table":
            label = dict(attributes).get("aria-label", "")
            if re.search(r"\b(?:offensive|defensive) starters\b", label, re.I):
                self.table = (label, [])
                self.tables.append(self.table)
        elif self.table and tag == "tr":
            self.row = []
        elif self.row is not None and tag == "td":
            self.cell = []

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag == "td" and self.cell is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            if self.row:
                self.table[1].append(self.row)
            self.row = None
        elif tag == "table":
            self.table = None


def name_key(name):
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    name = re.sub(r"\s+(jr\.?|sr\.?|ii|iii|iv)$", "", name)
    return re.sub(r"[^a-z0-9]", "", name)


def normalize_name(name):
    if "," not in name:
        return name.strip()
    last, first = name.rsplit(",", 1)
    return f"{first.strip()} {last.strip()}"


def roster(team_id):
    payload = api(f"teams/{team_id}/roster?season=2026")
    if payload.get("season", {}).get("year", 2026) != 2026:
        raise ValueError(f"Wrong roster season for {team_id}")
    return {name_key(player["fullName"]): player
            for group in payload.get("athletes", [])
            for player in group.get("items", [])}


def game_metrics(event_id):
    metrics = Counter()
    data = api(f"summary?event={event_id}")
    for team in data.get("boxscore", {}).get("players", []):
        team_id = team["team"]["id"]
        for category in team["statistics"]:
            kind = category["name"]
            if kind not in STAT_FIELDS:
                continue
            for item in category["athletes"]:
                athlete = item["athlete"]
                for key, value in zip(category["labels"], item["stats"]):
                    if key not in STAT_FIELDS[kind]:
                        continue
                    try:
                        number = float(value)
                    except (ValueError, TypeError):
                        continue
                    for identity in (athlete["id"], name_key(athlete["displayName"])):
                        metrics[team_id, identity, kind, key] = number
    return metrics


def completed(event):
    return event["competitions"][0].get("status", {}).get("type", {}).get("completed", False)


def prior_games(events, kickoff):
    return {event["id"] for event in events
            if completed(event) and datetime.fromisoformat(event["date"]) < kickoff}


def sidearm_lineups(url):
    units = {}
    for label, rows in StarterTables(fetch(url)).tables:
        team = "gt" if label.startswith("Georgia Tech ") else "opponent"
        side = "offense" if "Offensive" in label else "defense"
        if len(rows) != 11 or any(len(row) != 3 for row in rows):
            raise ValueError(f"Unexpected starter table for {label}: {rows}")
        units.setdefault(team, {})[side] = rows
    return units


def player_data(team_id, number, name, position, record, metrics, bios, defensive=False):
    bio = dict(bios.get(name_key(name), {}))
    if not bio.get("Hometown") and (record.get("birthPlace") or {}).get("displayText"):
        bio["Birthplace"] = record["birthPlace"]["displayText"]
    for label, value in (("Class", (record.get("experience") or {}).get("displayValue")),
                         ("Height", record.get("displayHeight")), ("Weight", record.get("displayWeight"))):
        if value:
            bio[label] = value
    identity = record.get("id")
    if defensive:
        categories = ("defensive", "interceptions")
    elif position == "QB":
        categories = ("passing", "rushing")
    elif position in ("RB", "HB", "FB", "TB"):
        categories = ("rushing", "receiving")
    else:
        categories = ("receiving", "rushing", "passing")
    stats = []
    metric = None
    for kind in categories:
        for key, (label, short_label) in STAT_FIELDS[kind].items():
            value = metrics.get((team_id, identity, kind, key),
                                metrics.get((team_id, name_key(name), kind, key)))
            if value is not None:
                stats.append({"label": label, "value": value})
                if metric is None and short_label:
                    metric = f"{value:,g} {short_label}"
    return {"name": name, "position": position, "number": str(number), "stats": stats, "bio": bio,
            **({"metric": metric} if metric else {}),
            **({"photo": record["headshot"]["href"]} if (record.get("headshot") or {}).get("href") else {})}


def build_team(team, starters, roster_data, metrics, bios, is_gt):
    name = team.get("location") or team.get("shortDisplayName") or team["displayName"]
    result = {"name": name, "abbr": team["abbreviation"], "color": "#b3a369" if is_gt else "#" + team.get("color", "7c94a6")}
    for side in ("offense", "defense"):
        result[side] = []
        for number, raw_name, position in starters.get(side, []):
            player_name = normalize_name(raw_name)
            record = roster_data.get(name_key(player_name), {})
            if not record:
                candidates = [p for p in roster_data.values()
                              if str(p.get("jersey")) == str(number)
                              and name_key(p["fullName"].split(" ", 1)[-1]) == name_key(player_name.split(" ", 1)[-1])]
                if len(candidates) == 1:
                    record = candidates[0]
            result[side].append(player_data(team["id"], number, record.get("fullName", player_name),
                                           position, record, metrics, bios, defensive=side == "defense"))
    starter_names = {name_key(player["name"]) for side in ("offense", "defense") for player in result[side]}
    result["contributors"] = []
    for key, record in roster_data.items():
        if key in starter_names:
            continue
        position = record.get("position", {})
        player = player_data(team["id"], record.get("jersey", ""), record["fullName"],
                             position.get("abbreviation", "—"), record, metrics, bios,
                             defensive=position.get("parent", {}).get("abbreviation") == "DEF")
        if player["stats"]:
            result["contributors"].append(player)
    return result


def official_portrait(bio):
    try:
        match = re.search(r'<meta property="og:image" content="([^"]+)"', fetch(bio))
        return match.group(1).replace("&amp;", "&") if match else None
    except (URLError, TimeoutError):
        return None


def portrait_bios(team):
    roster_url = OPPONENT_ROSTERS.get(team["abbr"])
    missing = {name_key(player["name"]): player["name"]
               for player in team["offense"] + team["defense"] if not player.get("photo")}
    if not roster_url or not missing:
        return {}
    try:
        markup = fetch(roster_url)
    except (URLError, TimeoutError):
        return {}
    bios = {}
    for href, slug in re.findall(r'href="(/sports/[^/]+/roster/(?:player/)?([a-z0-9-]+)(?:/\d+)?)/?"', markup):
        name = missing.get(name_key(slug.replace("-", " ")))
        if name:
            bios[name] = urljoin(roster_url, href)
    return bios


def roster_bios(abbr):
    """Extract the official roster's structured fields without copying its bio prose."""
    url = OPPONENT_ROSTERS.get(abbr)
    if not url:
        return {}
    try:
        markup = fetch(url)
    except (URLError, TimeoutError):
        return {}
    match = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', markup, re.S)
    if not match:
        return {}
    values = json.loads(match.group(1))

    def read(record, *fields):
        for field in fields:
            index = record.get(field)
            if isinstance(index, int) and 0 <= index < len(values):
                value = values[index]
                if isinstance(value, str) and value.strip() not in ("", "-", "—"):
                    return unescape(value.strip())
        return ""

    records = {}
    for record in values:
        if not isinstance(record, dict) or not ({"high_school", "highSchool"} & record.keys()):
            continue
        name = read(record, "full_name") or " ".join(
            filter(None, (read(record, "first_name", "firstName"), read(record, "last_name", "lastName"))))
        if not name:
            continue
        fields = {
            "Hometown": read(record, "hometown"),
            "High school": read(record, "high_school", "highSchool"),
            "Previous school": read(record, "previous_school", "previousSchool"),
        }
        if not fields["High school"] and re.search(r"\b(?:H\.S\.|High School)$", fields["Previous school"], re.I):
            fields["High school"] = fields.pop("Previous school")
        records.setdefault(name_key(name), {}).update({label: value for label, value in fields.items() if value})
    return records


def main():
    schedule = api("teams/59/schedule?season=2026")
    if schedule["season"]["year"] != 2026:
        raise ValueError("Wrong schedule season")
    events = schedule["events"]
    manual = json.loads((Path(__file__).parent / "lineup-game-books.json").read_text())
    stat_games = {event["id"] for event in events if completed(event)}
    pregame_ids = {}
    for event in events:
        if completed(event):
            continue
        kickoff = datetime.fromisoformat(event["date"])
        opponent_id = next(item["team"]["id"] for item in event["competitions"][0]["competitors"]
                           if item["team"]["id"] != "59")
        opponent_schedule = api(f"teams/{opponent_id}/schedule?season=2026")
        ids = prior_games(events, kickoff) | prior_games(opponent_schedule["events"], kickoff)
        pregame_ids[event["id"]] = ids
        stat_games.update(ids)
    with ThreadPoolExecutor(max_workers=6) as executor:
        event_ids = sorted(stat_games)
        metrics_by_game = dict(zip(event_ids, executor.map(game_metrics, event_ids)))

    def build_game(entry):
        number, event = entry
        game_id = event["id"]
        competition = event["competitions"][0]
        gt, opponent = sorted(competition["competitors"], key=lambda item: item["team"]["id"] != "59")
        source = BOX_SCORES.get(game_id) or manual.get(game_id, {}).get("source")
        units = manual.get(game_id, {}).get("units", {})
        if game_id in BOX_SCORES:
            units = sidearm_lineups(source)
        complete = all(len(units.get(team, {}).get(side, [])) == 11 for team in ("gt", "opponent") for side in ("offense", "defense"))
        if not complete:
            raise ValueError(f"Incomplete starter data for {event['name']}: {[(k, list(v)) for k, v in units.items()]}")
        final = completed(event)
        metrics = Counter()
        for event_id in pregame_ids.get(game_id, {game_id}):
            metrics.update(metrics_by_game[event_id])
        score = f'GT {gt["score"]["displayValue"]}–{opponent["score"]["displayValue"]} {opponent["team"]["abbreviation"]}' if final else ""
        return {"id": game_id, "number": number, "date": event["date"], "home": gt["homeAway"] == "home",
                "lineupStatus": "Projected from depth charts" if manual.get(game_id, {}).get("projection") else "Official game starters",
                "source": source, "score": score, "statScope": "game" if final else "season",
                "gt": build_team(gt["team"], units["gt"], gt_roster, metrics, team_bios["GT"], True),
                "opponent": build_team(opponent["team"], units["opponent"], roster(opponent["team"]["id"]),
                                       metrics, team_bios.get(opponent["team"]["abbreviation"], {}), False)}

    gt_roster = roster("59")
    with ThreadPoolExecutor(max_workers=6) as executor:
        team_bios = dict(zip(OPPONENT_ROSTERS, executor.map(roster_bios, OPPONENT_ROSTERS)))
        games = list(executor.map(build_game, enumerate(events, 1)))
        bios = dict(OFFICIAL_PORTRAITS)
        for matches in executor.map(portrait_bios, (game["opponent"] for game in games)):
            bios.update(matches)
        portraits = dict(zip(bios, executor.map(official_portrait, bios.values())))
    for game in games:
        for team in (game["gt"], game["opponent"]):
            for player in team["offense"] + team["defense"]:
                if not player.get("photo") and portraits.get(player["name"]):
                    player["photo"] = portraits[player["name"]]
    (ROOT / "lineups-2026.json").write_text(json.dumps({"season": 2026, "games": games}, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"Wrote {len(games)} games with both starting units and ESPN headshots.")


if __name__ == "__main__":
    main()
