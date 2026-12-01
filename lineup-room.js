const elements = Object.fromEntries([
  "games", "game-meta", "game-title", "possession", "opponent-possession", "lineup-status",
  "field", "field-caption", "lineup-source", "player-profile", "group", "group-note",
  "show-field", "show-explorer", "field-view", "explorer-view", "explorer-scope",
  "explorer-search", "explorer-team", "explorer-group", "explorer-players",
  "explorer-results-status", "explorer-comparison",
].map((id) => [id, document.getElementById(id)]));

const scoutingGroups = {
  coverage: { positions: ["receiver", "secondary", "safety"], offense: "Receiving yards", defense: "Passes defended" },
  run: { positions: ["back", "linebacker"], offense: "Rushing yards", defense: "Total tackles" },
  trenches: { positions: ["line", "front"], defense: "Sacks" },
  tight: { positions: ["tight", "safety", "linebacker"], offense: "Receiving yards", defense: "Total tackles" },
};

const schoolColors = {
  COLO: "#a99972", TENN: "#ff8200", MER: "#f16b27", STAN: "#aa2635",
  DUKE: "#4275db", VT: "#9d4663", BC: "#a75261", PITT: "#edbf54",
  LOU: "#d82d47", CLEM: "#f48032", WAKE: "#a99463", UGA: "#d83652",
};

const state = { games: [], game: null, selected: null, comparison: [] };

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function positionGroup(position) {
  if (/^(OL|[LR][TG]|C|G|OC|OT|OG|T)$/.test(position)) return "line";
  if (/^(QB|RB|HB|FB|TB)$/.test(position)) return "back";
  if (/^(WR|FL|SE|SL|SLOT)$/.test(position)) return "receiver";
  if (position === "TE") return "tight";
  if (/^(DL|DE|DT|NT|NG|EDGE|LE|RE)$/.test(position)) return "front";
  if (/LB|MIKE|WILL|SAM|JACK|BUCK/.test(position)) return "linebacker";
  if (/^(S|FS|SS|SAF|DS|ROV)$/.test(position)) return "safety";
  return "secondary";
}

function formationRows(players, side) {
  const byGroup = (group) => players.filter((player) => positionGroup(player.position) === group);
  if (side === "defense") {
    const secondary = byGroup("secondary");
    const safeties = byGroup("safety");
    if (!safeties.length && secondary.length >= 4) safeties.push(...secondary.splice(-2));
    return [safeties, [...secondary, ...byGroup("linebacker")], byGroup("front")];
  }
  const [wideLeft, ...wideRight] = byGroup("receiver");
  const backfield = byGroup("back");
  return [
    [wideLeft, ...byGroup("line"), ...byGroup("tight")].filter(Boolean),
    [...wideRight.slice(0, 1), ...backfield.filter((p) => p.position === "QB"), ...wideRight.slice(1)],
    backfield.filter((p) => p.position !== "QB"),
  ];
}

function portrait(player) {
  const frame = node("span", "portrait");
  frame.setAttribute("aria-hidden", "true");
  frame.append(node("span", "initials", player.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("")));
  if (player.photo) {
    const image = node("img");
    image.alt = "";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("load", () => frame.classList.add("has-photo"), { once: true });
    image.src = player.photo;
    frame.append(image);
  }
  return frame;
}

function playerCard(player, team, lane) {
  const card = node("button", "player-card");
  card.type = "button";
  card.style.setProperty("--lane", lane);
  card.dataset.group = positionGroup(player.position);
  card.setAttribute("aria-label", `${team.name}, ${player.position}, ${player.name}`);
  card.setAttribute("aria-pressed", "false");
  const [first, ...last] = player.name.split(" ");
  card.append(portrait(player), node("span", "position", player.position),
    node("small", "", first), node("strong", "", last.join(" ")));
  card.append(node("small", "metric", player.metric || `#${player.number}`));
  card.addEventListener("click", () => {
    const previous = state.selected;
    previous?.card.setAttribute("aria-pressed", "false");
    state.selected = previous?.card === card ? null : { player, team, card };
    if (state.selected) card.setAttribute("aria-pressed", "true");
    renderDesk();
  });
  return card;
}

function renderUnit(team, side) {
  const unit = node("section", `formation ${side}`);
  unit.style.setProperty("--team", schoolColors[team.abbr] || team.color);
  const endZone = node("h3", "end-zone");
  endZone.append(node("strong", "", team.name), node("small", "", side === "offense" ? "Offense" : "Defense"));
  const turf = node("div", "turf");
  const lines = node("div", "yard-lines");
  lines.setAttribute("aria-hidden", "true");
  for (const number of side === "defense" ? [10, 20, 30, 40, ""] : [40, 30, 20, 10, ""]) {
    const line = node("div");
    line.append(node("span", "", number), node("span", "", number));
    lines.append(line);
  }
  const formations = node("div", "formation-rows");
  const players = team[side] || [];
  const rows = formationRows(players, side);
  const included = new Set(rows.flat());
  rows[1].push(...players.filter((player) => !included.has(player)));
  for (const [i, playersOnRow] of rows.entries()) {
    if (!playersOnRow.length) continue;
    const row = node("div", "formation-row");
    const n = playersOnRow.length;
    const spacing = side === "defense" && i === 2 ? 2 : 4;
    const lanes = n === 1 ? [5] : i === 0 && side === "offense" && n === 7
      ? [1, 3, 4, 5, 6, 7, 9]
      : Array.from({ length: n }, (_, j) => Math.round(5 + (j - (n - 1) / 2) * Math.min(spacing, 8 / (n - 1))));
    playersOnRow.forEach((player, j) => row.append(playerCard(player, team, lanes[j])));
    formations.append(row);
  }
  turf.append(lines, formations);
  if (!players.length) turf.append(node("p", "field-message", "Starter list unavailable for this unit."));
  if (side === "defense") unit.append(endZone, turf);
  else unit.append(turf, endZone);
  return unit;
}

function highlightGroup() {
  const group = elements.group.value;
  const relevant = scoutingGroups[group]?.positions;
  for (const card of elements.field.querySelectorAll(".player-card")) {
    const matches = relevant?.includes(card.dataset.group);
    card.classList.toggle("is-highlighted", Boolean(matches));
    card.classList.toggle("is-muted", Boolean(relevant && !matches));
  }
  renderScoutingNote(group);
}

function activeUnits() {
  const { gt, opponent } = state.game;
  return elements.possession.value === "gt"
    ? { attacking: gt, defending: opponent }
    : { attacking: opponent, defending: gt };
}

function groupLeader(players, positions, label) {
  if (!label) return null;
  return players.filter((player) => positions.includes(positionGroup(player.position)))
    .map((player) => ({ name: player.name, value: player.stats?.find((stat) => stat.label === label)?.value }))
    .filter(({ value }) => Number.isFinite(value) && value > 0)
    .reduce((best, player) => !best || player.value > best.value ? player : best, null);
}

function renderScoutingNote(group) {
  const host = elements["group-note"];
  const config = scoutingGroups[group];
  if (!config) {
    host.replaceChildren(node("h3", "", "What to watch"),
      node("p", "", "Choose a matchup group for a scouting note about this possession."));
    return;
  }
  const { attacking, defending } = activeUnits();
  const offense = groupLeader(attacking.offense, config.positions, config.offense);
  const defense = groupLeader(defending.defense, config.positions, config.defense);
  const first = offense?.name || `${attacking.name}’s ${group === "tight" ? "tight ends" : group === "run" ? "backs" : "receivers"}`;
  const second = defense?.name || `${defending.name}’s ${group === "coverage" ? "secondary" : group === "trenches" ? "defensive front" : "linebackers"}`;
  const notes = {
    coverage: `Find ${first} before the snap. Watch whether ${second} follows the receiver across the formation or stays in an area. On deeper throws, look for safety help over the top.`,
    run: `Follow ${first} as the run develops. Watch whether ${second} gets to the gap before a blocker reaches the second level, and whether the runner has to bounce outside.`,
    trenches: `Start with ${attacking.name}’s tackles against ${second}. On passing downs, watch whether a blocker needs help from a tight end or running back, and whether the quarterback has room to step up.`,
    tight: `Watch where ${first} lines up and whether they release into a route. Look for ${second} underneath and a safety closing toward the middle of the field as the play develops.`,
  };
  host.replaceChildren(node("h3", "", "What to watch"), node("p", "", notes[group]));
  const evidence = [[offense, config.offense], [defense, config.defense]]
    .filter(([leader]) => leader)
    .map(([leader, label]) => `${leader.name} · ${leader.value.toLocaleString("en-US")} ${label.toLowerCase()}`);
  if (evidence.length) {
    const scope = state.game.statScope === "season" ? "2026 totals before kickoff" : "From this game’s box score";
    host.append(node("p", "scout-evidence", `${scope}: ${evidence.join(" / ")}`));
  }
}

function appendProfile(profile, player, team, heading) {
  profile.append(portrait(player), node(heading, "", player.name),
    node("p", "", `${team.name} · ${player.number ? "#" + player.number + " · " : ""}${player.position}`));
  const bio = Object.entries(player.bio || {}).filter(([, value]) => Boolean(value));
  const sectionHeading = heading === "h4" ? "h5" : "h3";
  if (bio.length) {
    const details = node("dl", "profile-stats");
    for (const [label, value] of bio) details.append(node("dt", "", label), node("dd", "", value));
    profile.append(node(sectionHeading, "profile-stat-heading", "Player bio"), details);
  }
  const season = state.game.statScope === "season";
  if (!player.stats?.length) {
    const message = positionGroup(player.position) === "line"
      ? "The public feed doesn't provide individual blocking or snap counts for this player."
      : season ? "No tracked season stats are available for this player before kickoff."
        : "No tracked stats appear in the box score for this player.";
    profile.append(node("p", "", message));
    return;
  }
  const stats = node("dl", "profile-stats");
  for (const { label, value } of player.stats) {
    stats.append(node("dt", "", label), node("dd", "", value.toLocaleString("en-US")));
  }
  profile.append(node(sectionHeading, "profile-stat-heading", season ? "2026 totals before kickoff" : "Game box score"), stats);
}

function renderDesk() {
  const profile = elements["player-profile"];
  profile.replaceChildren();
  if (!state.selected) {
    profile.append(node("h2", "", "Read the formation"),
      node("p", "", "Choose a player to open their card. Switch possession to see Georgia Tech on the other side of the ball."));
    return;
  }
  appendProfile(profile, state.selected.player, state.selected.team, "h2");
}

function renderComparison() {
  const host = elements["explorer-comparison"];
  host.replaceChildren();
  for (const entry of state.comparison) {
    const panel = node("article", "comparison-player");
    const remove = node("button", "explorer-remove", "Remove");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${entry.player.name} from comparison`);
    remove.addEventListener("click", () => toggleComparison(entry));
    panel.append(remove);
    appendProfile(panel, entry.player, entry.team, "h4");
    host.append(panel);
  }
}

function toggleComparison(entry) {
  const existing = state.comparison.some((item) => item.key === entry.key);
  state.comparison = existing
    ? state.comparison.filter((item) => item.key !== entry.key)
    : [...state.comparison.slice(-1), entry];
  for (const button of elements["explorer-players"].querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(state.comparison.some((item) => item.key === button.dataset.key)));
  }
  renderComparison();
}

function renderExplorer() {
  const { gt, opponent, statScope } = state.game;
  const search = elements["explorer-search"].value.trim().toLowerCase();
  const teamFilter = elements["explorer-team"].value;
  const group = elements["explorer-group"].value;
  const entries = Object.entries({ gt, opponent })
    .filter(([key]) => teamFilter === "all" || key === teamFilter)
    .flatMap(([key, team]) => [...team.offense, ...team.defense, ...(team.contributors || [])].map((player) => ({
      key: `${key}:${player.name}`, player, team,
    })))
    .filter(({ player }) => {
      const position = positionGroup(player.position);
      return player.name.toLowerCase().includes(search)
        && (group === "all" || position === group || (group === "secondary" && position === "safety"));
    })
    .sort((a, b) => a.player.name.localeCompare(b.player.name));
  elements["explorer-scope"].textContent = statScope === "season"
    ? "Projected starters and other players with 2026 stats before kickoff."
    : "Starting lineups and other players with stats in this game’s box score.";
  elements["explorer-team"].options[2].textContent = opponent.name;
  elements["explorer-results-status"].textContent = entries.length
    ? `${entries.length} ${entries.length === 1 ? "player" : "players"}`
    : "No players match these filters.";
  const list = elements["explorer-players"];
  list.replaceChildren(...entries.map((entry) => {
    const { key, player, team } = entry;
    const item = node("li");
    const button = node("button", "explorer-player");
    button.type = "button";
    button.dataset.key = key;
    button.setAttribute("aria-pressed", String(state.comparison.some((item) => item.key === key)));
    button.append(node("strong", "", player.name), node("small", "", `${team.name} · ${player.position}`));
    if (player.metric) button.append(node("span", "", player.metric));
    button.addEventListener("click", () => toggleComparison(entry));
    item.append(button);
    return item;
  }));
}

function setView(explorer) {
  elements["field-view"].hidden = explorer;
  elements["explorer-view"].hidden = !explorer;
  elements["show-field"].setAttribute("aria-pressed", String(!explorer));
  elements["show-explorer"].setAttribute("aria-pressed", String(explorer));
  elements.possession.closest("label").hidden = explorer;
  if (state.game && explorer) renderExplorer();
}

function renderField() {
  const { lineupStatus, source, statScope } = state.game;
  const { attacking, defending } = activeUnits();
  state.selected = null;
  elements.field.replaceChildren(renderUnit(defending, "defense"),
    node("div", "scrimmage", "Line of scrimmage"), renderUnit(attacking, "offense"));
  elements["lineup-status"].textContent = lineupStatus;
  elements["field-caption"].textContent = statScope === "season"
    ? "Player stats show 2026 totals before kickoff."
    : "Player stats show this game's box score.";
  const sourceLink = elements["lineup-source"];
  sourceLink.hidden = !source;
  if (source) sourceLink.href = source;
  highlightGroup();
  renderDesk();
}

function selectGame(game) {
  if (state.game !== game) {
    state.comparison = [];
    renderComparison();
  }
  state.game = game;
  const date = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(new Date(game.date));
  elements["game-meta"].textContent = `Game ${game.number} / ${date} / ${game.home ? "Home" : "Away"}${game.score ? " / " + game.score : ""}`;
  elements["game-title"].replaceChildren("Georgia Tech ", node("small", "", game.home ? "vs." : "at"), ` ${game.opponent.name}`);
  elements["opponent-possession"].textContent = `${game.opponent.name} offense`;
  for (const tab of elements.games.children) {
    if (tab.dataset.game === game.id) {
      tab.setAttribute("aria-current", "page");
      const strip = elements.games.getBoundingClientRect();
      const bounds = tab.getBoundingClientRect();
      if (bounds.right > strip.right) elements.games.scrollLeft += bounds.right - strip.right;
      else if (bounds.left < strip.left) elements.games.scrollLeft -= strip.left - bounds.left;
    } else {
      tab.removeAttribute("aria-current");
    }
  }
  renderField();
  if (!elements["explorer-view"].hidden) renderExplorer();
}

function gameFromUrl() {
  const params = new URLSearchParams(location.search);
  const oldOpponent = params.get("opponent")?.replace("BOSTON COL", "Boston College");
  return state.games.find((game) => game.id === params.get("game")) ||
    state.games.find((game) => game.opponent.name.toLowerCase() === oldOpponent?.toLowerCase()) ||
    state.games.at(-1);
}

async function init() {
  try {
    const response = await fetch("./lineups-2026.json");
    if (!response.ok) throw new Error("Lineups unavailable");
    state.games = (await response.json()).games;
    for (const game of state.games) {
      const tab = node("a");
      tab.href = `?game=${encodeURIComponent(game.id)}`;
      tab.dataset.game = game.id;
      tab.append(node("small", "", `Game ${game.number}`),
        node("strong", "", `${game.home ? "vs." : "at"} ${game.opponent.abbr}`));
      tab.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        if (state.game === game) return;
        history.pushState(null, "", tab.href);
        selectGame(game);
      });
      elements.games.append(tab);
    }
    elements.possession.addEventListener("change", renderField);
    elements.group.addEventListener("change", highlightGroup);
    elements["show-field"].addEventListener("click", () => setView(false));
    elements["show-explorer"].addEventListener("click", () => setView(true));
    elements["explorer-search"].addEventListener("input", renderExplorer);
    elements["explorer-team"].addEventListener("change", renderExplorer);
    elements["explorer-group"].addEventListener("change", renderExplorer);
    window.addEventListener("popstate", () => selectGame(gameFromUrl()));
    selectGame(gameFromUrl());
  } catch (error) {
    elements["lineup-status"].textContent = "Lineups unavailable";
    elements.field.replaceChildren(node("p", "field-message", "The 2026 lineup file could not be loaded. Reload the page to try again."));
    console.error(error);
  }
}

init();
