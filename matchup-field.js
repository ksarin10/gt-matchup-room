const MATCHUP_FIELD_TYPES = [
  ["wr_db", "Receivers vs defensive backs"],
  ["run_lb", "Runners vs linebackers"],
  ["te_s", "Tight ends vs safeties"],
  ["db_wr", "Defensive backs vs receivers"],
  ["lb_te", "Linebackers vs tight ends"],
];

const matchupFieldState = {
  opponent: "",
  type: "wr_db",
  gt: "",
  opp: "",
  matchups: [],
};

function fieldTeamName(opponent) {
  const names = {
    "BOSTON COL": "Boston College",
    GEORGIA: "Georgia",
    "NC STATE": "NC State",
    PITTSBURGH: "Pittsburgh",
    SYRACUSE: "Syracuse",
  };
  return names[opponent] || opponent;
}

function fieldUnit(rows, side, name) {
  const isGT = side === "gt";
  const players = new Map(rows.map((row) => [
    isGT ? row.gtPlayer : row.oppPlayer,
    isGT ? row.gtPosition : row.oppPosition,
  ]));
  const buttons = [...players].map(([player, position]) => `
    <button class="field-player" type="button" data-side="${side}" data-player="${escapeHtml(player)}"
      aria-label="${escapeHtml(name)}, ${escapeHtml(position)}, ${escapeHtml(player)}"
      aria-pressed="${matchupFieldState[side] === player}">
      <span class="field-position" aria-hidden="true">${escapeHtml(position)}</span>
      <span class="field-player-name">${escapeHtml(player)}</span>
    </button>`).join("");
  return `
    <div class="field-unit${isGT ? " field-unit--gt" : ""}">
      <h3>${escapeHtml(name)}</h3>
      <div class="field-players">${buttons}</div>
    </div>`;
}

function renderMatchupField(opponent, matchups) {
  const state = matchupFieldState;
  if (state.opponent !== opponent) {
    Object.assign(state, { opponent, gt: "", opp: "" });
  }
  state.matchups = matchups;

  $("#fieldGames").innerHTML = opponentsAll().map((team) => {
    const url = new URL(window.location.href);
    url.searchParams.set("opponent", team);
    if (team !== opponent) url.searchParams.delete("detail");
    url.hash = "explorerTitle";
    return `<a href="${escapeHtml(url.pathname + url.search + url.hash)}" data-opponent="${escapeHtml(team)}"
      ${team === opponent ? 'aria-current="true"' : ""}>${escapeHtml(fieldTeamName(team))}</a>`;
  }).join("");

  const available = MATCHUP_FIELD_TYPES.filter(([key]) => matchups.some((row) => row.type === key));
  const types = $("#fieldTypes");
  const field = $("#matchupField");
  const selection = $("#fieldSelection");
  const detail = $("#fieldDetail");
  if (!available.length) {
    types.replaceChildren();
    field.replaceChildren();
    selection.textContent = "No player matchups are available for this game.";
    renderExplorerDetail(null, opponent, detail);
    return;
  }

  if (!available.some(([key]) => key === state.type)) state.type = available[0][0];
  const rows = matchups.filter((row) => row.type === state.type);
  const opponentName = fieldTeamName(opponent);
  const gtOffense = rows[0].phase === "offense";
  const gtUnit = fieldUnit(rows, "gt", `Georgia Tech ${gtOffense ? "offense" : "defense"}`);
  const opponentUnit = fieldUnit(rows, "opp", `${opponentName} ${gtOffense ? "defense" : "offense"}`);
  types.innerHTML = available.map(([key, label]) =>
    `<button type="button" data-type="${key}" aria-pressed="${key === state.type}">${label}</button>`
  ).join("");
  field.innerHTML = `
    ${gtOffense ? opponentUnit : gtUnit}
    <div class="field-scrimmage"><span>Line of scrimmage</span></div>
    ${gtOffense ? gtUnit : opponentUnit}`;

  const exact = rows.find((row) => row.gtPlayer === state.gt && row.oppPlayer === state.opp);
  renderExplorerDetail(exact || null, opponent, detail);
  if (exact) {
    selection.textContent = "Select a different player to change the comparison.";
    return;
  }

  const player = state.gt || state.opp;
  if (!player) {
    selection.textContent = "Select either team’s player to see their stats and available comparisons.";
    return;
  }

  const candidates = rows.filter((row) => state.gt ? row.gtPlayer === state.gt : row.oppPlayer === state.opp);
  const sample = candidates[0];
  const stats = playerSeasonSummary(state.gt ? GT_TEAM : opponent, player, state.gt ? sample.gtSummarySide : sample.oppSummarySide);
  selection.innerHTML = `
    <h3>${escapeHtml(player)}</h3>
    <p>${escapeHtml(stats)}</p>
    <p>${state.gt && state.opp ? "This pair has no comparison. Choose another player below." : "Choose a matchup to compare their grades."}</p>
    <div class="field-options" role="group" aria-label="Available comparisons">
      ${candidates.map((row) => `<button type="button" data-comparison="${escapeHtml(row.id)}">
        ${escapeHtml(state.gt ? row.oppPlayer : row.gtPlayer)} (${formatSigned(row.edge, 1)})
      </button>`).join("")}
    </div>`;
}

function setupMatchupField() {
  const state = matchupFieldState;
  const room = $(".field-room");
  room.addEventListener("click", (event) => {
    const control = event.target.closest("a, button");
    if (!control) return;
    const { opponent, type, player, side, comparison } = control.dataset;
    if (opponent) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (opponent !== state.opponent) setActiveOpponent(opponent);
    } else if (type) {
      if (type !== state.type) Object.assign(state, { type, gt: "", opp: "" });
    } else if (player) {
      state[side] = state[side] === player ? "" : player;
    } else if (comparison) {
      const row = state.matchups.find((item) => item.id === comparison);
      if (!row) return;
      Object.assign(state, { gt: row.gtPlayer, opp: row.oppPlayer });
    } else {
      return;
    }

    if (!opponent) renderMatchupField(state.opponent, state.matchups);
    const replacement = [...room.querySelectorAll("a, button")].find((item) => {
      if (opponent) return item.dataset.opponent === opponent;
      if (type) return item.dataset.type === type;
      if (player) return item.dataset.player === player && item.dataset.side === side;
      return item.dataset.player === state.opp && item.dataset.side === "opp";
    });
    replacement?.focus({ preventScroll: true });
  });
}
