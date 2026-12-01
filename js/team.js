import { supabase } from "/js/supabase.js";

/* =====================================================
   STATE
===================================================== */

let tournamentMatches = [];
let allResults = [];
let currentView = "combined";
let currentUserTeam = null;

/* =====================================================
   GET TOURNAMENT ID
===================================================== */

function getTournamentId() {
  const params = new URLSearchParams(window.location.search);
  return params.get("id") || localStorage.getItem("lastTournament");
}

/* =====================================================
   LOAD RESULTS
===================================================== */

async function loadResults() {
  const tournamentId = getTournamentId();

  if (!tournamentId) {
    showNoSelection();
    return;
  }

  showSkeletonLoader();

  try {
    const { data: matches, error: matchError } = await supabase
      .rpc("get_public_tournament_matches", {
        p_tournament_id: tournamentId
      });

    if (matchError) throw matchError;

    tournamentMatches = matches || [];

    const { data: results, error: resultError } = await supabase
      .from("match_results")
      .select("*")
      .eq("tournament_id", tournamentId);

    if (resultError) throw resultError;

    allResults = results || [];

    // Public results pages must also work for visitors without a login session.
    const { data: { session }, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError) throw sessionError;

    currentUserTeam = null;

    if (session?.user) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("team_name")
        .eq("id", session.user.id)
        .single();

      if (profileError && profileError.code !== "PGRST116") {
        console.error("Profile query error:", profileError);
      }

      currentUserTeam = profile?.team_name || null;
    }

    document.getElementById("noTournamentMessage").style.display = "none";
    document.getElementById("resultContainer").style.display = "block";

    createMatchTabs();
  } catch (error) {
    console.error("Error loading tournament results:", error);

    const tbody = document.querySelector("#resultTable tbody");
    tbody.innerHTML = "";

    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 10;
    cell.style.cssText =
      "text-align:center;padding:32px;color:var(--text-muted);";
    cell.textContent = "Unable to load results. Please refresh the page.";

    row.appendChild(cell);
    tbody.appendChild(row);

    document.getElementById("resultContainer").style.display = "block";
  }
}

/* =====================================================
   CREATE MATCH TABS
===================================================== */

function createMatchTabs() {

  const tabsContainer = document.getElementById("matchTabs");

  if (!tabsContainer) {
    console.error("ERROR: #matchTabs element not found");
    return;
  }

  tabsContainer.innerHTML = "";

  if (tournamentMatches.length === 0) {
    console.warn("No child matches found");

    tabsContainer.style.display = "none";
    currentView = "legacy";

    renderTable(allResults, "individual");
    return;
  }

  tabsContainer.style.display = "flex";

  tournamentMatches.forEach(match => {

    const button = document.createElement("button");

    button.type = "button";
    button.className = "match-tab";

    button.textContent =
      match.match_name || `Match ${match.match_number}`;

    button.dataset.view = match.id;

    button.addEventListener("click", () => {
      selectView(match.id);
    });

    tabsContainer.appendChild(button);
  });

  /* COMBINED TAB */

  const combinedButton = document.createElement("button");

  combinedButton.type = "button";
  combinedButton.className = "match-tab";
  combinedButton.textContent = "Combined Result";
  combinedButton.dataset.view = "combined";

  combinedButton.addEventListener("click", () => {
    selectView("combined");
  });

  tabsContainer.appendChild(combinedButton);

  selectView("combined");
}

/* =====================================================
   SELECT TAB
===================================================== */

function selectView(view) {

  currentView = view;

  document.querySelectorAll(".match-tab").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.view === view
    );
  });

  if (view === "combined") {
    const combinedResults = buildCombinedResults();
    renderTable(combinedResults, "combined");
    return;
  }

  const selectedMatch = tournamentMatches.find(
    match => match.id === view
  );

  const matchResults = allResults
    .filter(result => result.match_id === view)
    .sort((a, b) =>
      Number(b.total_points || 0) - Number(a.total_points || 0)
    );

  renderTable(matchResults, "individual");

  const label = document.querySelector(".table-label");

  if (label) {
    label.innerHTML = `
      <span class="label-dot"></span>
      ${escapeHTML(
        selectedMatch?.match_name ||
        `Match ${selectedMatch?.match_number || ""}`
      )} Results
    `;
  }
}

/* =====================================================
   BUILD COMBINED RESULTS
===================================================== */

function buildCombinedResults() {
  const playerMap = new Map();

  allResults.forEach(result => {
    const key = result.user_id ||
      `${result.team_name || ""}_${result.in_game_name || ""}`;

    if (!playerMap.has(key)) {
      playerMap.set(key, {
        user_id: result.user_id,
        team_name: result.team_name,
        in_game_name: result.in_game_name,
        total_points: 0,
        total_kills: 0
      });
    }

    const player = playerMap.get(key);

    const points = Number(result.total_points || 0);
    const kills = Number(result.kills || 0);

    player.total_points += points;
    player.total_kills += kills;
  });

  return Array.from(playerMap.values()).sort((a, b) => {
    if (b.total_points !== a.total_points) {
      return b.total_points - a.total_points;
    }

    return b.total_kills - a.total_kills;
  });
}

/* =====================================================
   POPULATE PODIUM
===================================================== */

function populatePodium(data) {
  const podiumSection = document.getElementById("podiumSection");

  if (!data || data.length === 0) {
    if (podiumSection) podiumSection.style.display = "none";
    return;
  }

  if (podiumSection) podiumSection.style.display = "block";

  const setSlot = (rank, player) => {
    const nameEl = document.getElementById(`p${rank}name`);
    const ignEl = document.getElementById(`p${rank}ign`);
    const ptsEl = document.getElementById(`p${rank}pts`);
    const card = document.getElementById(`podium${rank}`);

    if (card) card.style.display = "flex";

    if (nameEl) {
      nameEl.textContent = player?.team_name || "—";
    }

    if (ignEl) {
      ignEl.textContent = player?.in_game_name || "—";
    }

    if (ptsEl) {
      ptsEl.textContent =
        player ? `${Number(player.total_points || 0)} pts` : "—";
    }

    if (card && !player) {
      card.style.display = "none";
    }
  };

  setSlot(1, data[0] || null);
  setSlot(2, data[1] || null);
  setSlot(3, data[2] || null);
}

/* =====================================================
   RENDER TABLE
===================================================== */

function renderTable(data, mode = "individual") {

  const table = document.getElementById("resultTable");
  const thead = table.querySelector("thead");
  const tbody = table.querySelector("tbody");

  tbody.innerHTML = "";

  document.getElementById("noTournamentMessage").style.display = "none";
  document.getElementById("resultContainer").style.display = "block";

  const label = document.querySelector(".table-label");

  if (label) {
    label.innerHTML = `
      <span class="label-dot"></span>
      ${mode === "combined" ? "Combined Results" : "Match Results"}
    `;
  }

  let headers = [];

  if (mode === "combined") {
    headers = [
      "Rank",
      "Team",
      "IGL",
      "Total Kills",
      "Total"
    ];
  } else {
    headers = [
      "Rank",
      "Team",
      "IGL",
      "Kills",
      "Place",
      "Total"
    ];
  }

  const headerRow = document.createElement("tr");

  headers.forEach((header, index) => {
    const th = document.createElement("th");
    th.textContent = header;

    if (index === 0) th.className = "col-rank";
    if (index === 1) th.className = "col-team";
    if (index === 2) th.className = "col-ign";

    headerRow.appendChild(th);
  });

  thead.innerHTML = "";
  thead.appendChild(headerRow);

  if (!data || data.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = headers.length;
    cell.style.cssText =
      "text-align:center;padding:32px;color:var(--text-muted);font-size:14px;";

    cell.textContent = "Results not available yet";

    row.appendChild(cell);
    tbody.appendChild(row);

    populatePodium([]);
    return;
  }

  populatePodium(data);

  data.forEach((player, index) => {
    const row = document.createElement("tr");

    row.style.animationDelay = `${index * 35}ms`;

    if (
      currentUserTeam &&
      player.team_name === currentUserTeam
    ) {
      row.classList.add("highlight-row");
    }

    addCell(row, index < 3
      ? ["🥇", "🥈", "🥉"][index]
      : index + 1
    );

    addCell(row, player.team_name || "—");
    addCell(row, player.in_game_name || "—");

    if (mode === "combined") {
      addCell(row, player.total_kills || 0);
      addCell(row, player.total_points || 0);

    } else {
      addCell(row, player.kills || 0);
      addCell(row, player.placement || 0);
      addCell(row, player.total_points || 0);
    }

    tbody.appendChild(row);
  });
}

/* =====================================================
   TABLE CELL HELPER
===================================================== */

function addCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value;
  row.appendChild(cell);
}

/* =====================================================
   HTML ESCAPE
===================================================== */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

/* =====================================================
   NO TOURNAMENT SELECTED
===================================================== */

function showNoSelection() {
  document.getElementById("noTournamentMessage").style.display = "flex";
  document.getElementById("resultContainer").style.display = "none";

  const btn = document.getElementById("goBackBtn");

  if (btn) {
    btn.addEventListener("click", () => {
      window.location.href = "/join.html";
    });
  }
}

/* =====================================================
   SKELETON LOADER
===================================================== */

function showSkeletonLoader(rows = 8) {
  const tbody = document.querySelector("#resultTable tbody");

  tbody.innerHTML = "";

  const podium = document.getElementById("podiumSection");
  if (podium) podium.style.display = "none";

  for (let i = 0; i < rows; i++) {
    const row = document.createElement("tr");

    row.style.animationDelay = `${i * 40}ms`;

    const cells = [
      "sk-rank",
      "sk-name",
      "sk-name",
      "sk-small",
      "sk-small",
      "sk-small"
    ];

    cells.forEach(cls => {
      const td = document.createElement("td");
      const div = document.createElement("div");

      div.className = `skeleton ${cls}`;

      td.appendChild(div);
      row.appendChild(td);
    });

    tbody.appendChild(row);
  }
}

/* =====================================================
   RUN
===================================================== */

loadResults();