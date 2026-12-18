
import { supabase } from "/js/supabase.js";

let currentMode = "season";
let currentTypeFilter = "all";
let leaderboardData = [];
let timerInterval;
let leaderboardRequestId = 0;

/* ================= INIT ================= */

document.addEventListener("DOMContentLoaded", () => {
  setupToggle();
  setupTypeFilters();
  loadSeasonLeaderboard();
  loadSeasonInfoBox();
});

/* ================= ERROR HANDLING ================= */

function handleError(message, error) {
  console.error(message, error);

  const container = document.getElementById("leaderboardContainer");

  if (container) {
    container.innerHTML = "";

    const empty = document.createElement("div");
    empty.className = "lb-empty";

    const p = document.createElement("p");
    p.textContent = message;

    empty.appendChild(p);
    container.appendChild(empty);
  }
}

/* ================= FETCH ALL ROWS ================= */

async function fetchAllRows(query, pageSize = 500) {
  let allRows = [];
  let from = 0;

  while (true) {
    const { data, error } = await query.range(from, from + pageSize - 1);

    if (error) throw error;

    if (!data || data.length === 0) break;

    allRows = allRows.concat(data);

    if (data.length < pageSize) break;

    from += pageSize;
  }

  return allRows;
}

/* ================= SEASON / WEEKLY TOGGLE ================= */

function setupToggle() {
  const toggle = document.getElementById("leaderboardToggle");

  if (!toggle) return;

  const buttons = toggle.querySelectorAll("button");

  buttons.forEach(btn => {
    btn.addEventListener("click", () => {
      buttons.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");

      if (btn.dataset.mode === "weekly") {
        toggle.classList.add("total-active");
      } else {
        toggle.classList.remove("total-active");
      }

      currentMode = btn.dataset.mode;

      if (currentMode === "season") {
        document.getElementById("leaderboardTitle").textContent =
          "Season Leaderboard";

        loadSeasonLeaderboard();
        loadSeasonInfoBox();

      } else {
        document.getElementById("leaderboardTitle").textContent =
          "Weekly Leaderboard";

        loadWeeklyLeaderboard();
        startWeeklyTimer();
      }
    });
  });
}

/* ================= TYPE FILTER CHIPS ================= */

function setupTypeFilters() {
  const chips = document.querySelectorAll(".filter-chip");

  chips.forEach(chip => {
    chip.addEventListener("click", () => {
      chips.forEach(c => c.classList.remove("active"));
      chip.classList.add("active");

      currentTypeFilter = chip.dataset.type;

      if (currentMode === "season") {
        loadSeasonLeaderboard();
      } else {
        loadWeeklyLeaderboard();
      }
    });
  });
}

/* ================= GET TOURNAMENT IDS ================= */

async function getTournamentIds(mode) {
  let query = supabase
    .from("tournaments")
    .select("id, type");

  if (mode === "season") {
    const { data: season, error: seasonError } = await supabase
      .from("seasons")
      .select("id")
      .eq("status", "current")
      .single();

    if (seasonError) {
      if (seasonError.code === "PGRST116") return [];
      throw seasonError;
    }

    if (!season) return [];

    query = query.eq("season_id", season.id);

  } else {
    const { start, end } = getISTWeekRange();

    query = query
      .gte("start_date", start)
      .lte("start_date", end);
  }

  if (currentTypeFilter !== "all") {
    query = query.eq("type", currentTypeFilter);
  }

  const tournaments = await fetchAllRows(query);

  return tournaments.map(t => t.id);
}

/* ================= FETCH MATCH RESULTS ================= */

async function getMatchResults(tournamentIds) {
  if (!tournamentIds || tournamentIds.length === 0) {
    return [];
  }

  const query = supabase
    .from("match_results")
    .select("user_id, team_name, kills, total_points, tournament_id")
    .in("tournament_id", tournamentIds);

  return await fetchAllRows(query);
}

/* ================= SEASON LEADERBOARD ================= */

async function loadSeasonLeaderboard() {
  const requestId = ++leaderboardRequestId;

  showLeaderboardSkeleton();

  const rankEl = document.getElementById("userRankText");
  if (rankEl) rankEl.textContent = "Loading...";

  try {
    const tournamentIds = await getTournamentIds("season");

    if (requestId !== leaderboardRequestId) return;

    if (tournamentIds.length === 0) {
      leaderboardData = [];
      renderLeaderboard([]);
      showUserRank([], requestId);
      return;
    }

    const results = await getMatchResults(tournamentIds);

    if (requestId !== leaderboardRequestId) return;

    const resolvedResults = await resolveTeamNames(results);

    if (requestId !== leaderboardRequestId) return;

    buildLeaderboard(resolvedResults, requestId);

  } catch (error) {
    if (requestId !== leaderboardRequestId) return;

    handleError("Unable to load season leaderboard. Please try again.", error);

    if (rankEl) rankEl.textContent = "Unable to load rank";
  }
}

/* ================= WEEKLY LEADERBOARD ================= */

async function loadWeeklyLeaderboard() {
  const requestId = ++leaderboardRequestId;

  showLeaderboardSkeleton();

  const rankEl = document.getElementById("userRankText");
  if (rankEl) rankEl.textContent = "Loading...";

  try {
    const tournamentIds = await getTournamentIds("weekly");

    if (requestId !== leaderboardRequestId) return;

    if (tournamentIds.length === 0) {
      leaderboardData = [];
      renderLeaderboard([]);
      showUserRank([], requestId);
      return;
    }

    const results = await getMatchResults(tournamentIds);

    if (requestId !== leaderboardRequestId) return;

    if (results.length === 0) {
      leaderboardData = [];
      renderLeaderboard([]);
      showUserRank([], requestId);
      return;
    }

    const resolvedResults = await resolveTeamNames(results);

    if (requestId !== leaderboardRequestId) return;

    buildLeaderboard(resolvedResults, requestId);

  } catch (error) {
    if (requestId !== leaderboardRequestId) return;

    handleError("Unable to load weekly leaderboard. Please try again.", error);

    if (rankEl) rankEl.textContent = "Unable to load rank";
  }
}

/* ================= RESOLVE CURRENT TEAM NAMES ================= */

// All historical points earned by a player are credited to
// the team name currently saved in that player's profile.

async function resolveTeamNames(results) {
  if (!results || results.length === 0) {
    return [];
  }

  const userIds = [
    ...new Set(
      results
        .map(r => r.user_id)
        .filter(Boolean)
    )
  ];

  if (userIds.length === 0) {
    return results;
  }

  const profileMap = {};
  const chunkSize = 200;

  for (let i = 0; i < userIds.length; i += chunkSize) {
    const chunk = userIds.slice(i, i + chunkSize);

    const { data: profiles, error } = await supabase
      .from("profiles")
      .select("id, team_name")
      .in("id", chunk);

    if (error) throw error;

    (profiles || []).forEach(profile => {
      profileMap[profile.id] = profile.team_name;
    });
  }

  return results.map(result => {
    const currentTeamName = result.user_id
      ? profileMap[result.user_id]
      : null;

    return {
      ...result,
      team_name: currentTeamName || result.team_name
    };
  });
}

/* ================= BUILD LEADERBOARD ================= */

function buildLeaderboard(results, requestId) {
  const map = {};

  results.forEach(r => {
    const teamName = (r.team_name || "Unknown Team").trim();

    if (!teamName) return;

    const key = teamName.toLowerCase();

    if (!map[key]) {
      map[key] = {
        team: teamName,
        kills: 0,
        points: 0
      };
    }

    map[key].kills += Number(r.kills) || 0;
    map[key].points += Number(r.total_points) || 0;
  });

  leaderboardData = Object.values(map).sort((a, b) => {
    return b.points - a.points || b.kills - a.kills;
  });

  const top50 = leaderboardData.slice(0, 50);

  const countEl = document.getElementById("lbCount");

  if (countEl) {
    countEl.textContent = `Top ${top50.length} teams`;
  }

  renderLeaderboard(top50);

  showUserRank(leaderboardData, requestId);
}

/* ================= RENDER ================= */

function renderLeaderboard(data) {
  const container = document.getElementById("leaderboardContainer");

  if (!container) return;

  container.innerHTML = "";

  if (!data || data.length === 0) {
    const empty = document.createElement("div");
    empty.className = "lb-empty";

    const p = document.createElement("p");
    p.textContent = "No data available for this filter";

    empty.appendChild(p);
    container.appendChild(empty);
    return;
  }

  data.forEach((team, index) => {
    const row = document.createElement("div");

    row.className = "leaderboard-row";
    row.style.animationDelay = `${index * 30}ms`;

    if (index === 0) row.classList.add("rank-1");
    if (index === 1) row.classList.add("rank-2");
    if (index === 2) row.classList.add("rank-3");

    const rankSpan = document.createElement("span");
    rankSpan.className = "rank";

    const medals = ["🥇", "🥈", "🥉"];

    rankSpan.textContent =
      index < 3 ? medals[index] : `#${index + 1}`;

    row.appendChild(rankSpan);

    const teamCol = document.createElement("span");
    teamCol.className = "team-col";

    const teamName = document.createElement("span");
    teamName.className = "team-name";
    teamName.textContent = team.team;

    teamCol.appendChild(teamName);
    row.appendChild(teamCol);

    const killsSpan = document.createElement("span");
    killsSpan.className = "kills";
    killsSpan.textContent = team.kills;

    row.appendChild(killsSpan);

    const ptsSpan = document.createElement("span");
    ptsSpan.className = "totalPoint";
    ptsSpan.textContent = team.points + " pts";

    row.appendChild(ptsSpan);

    container.appendChild(row);
  });
}

/* ================= SEARCH ================= */

window.searchLeaderboard = function () {
  const searchInput = document.getElementById("leaderboardSearch");

  if (!searchInput) return;

  const input = searchInput.value.trim().toLowerCase();

  const filtered = leaderboardData.filter(team =>
    team.team.toLowerCase().includes(input)
  );

  renderLeaderboard(filtered);
};

/* ================= SEASON INFO BOX ================= */

async function loadSeasonInfoBox() {
  clearInterval(timerInterval);

  const infoEl = document.getElementById("infoText");

  if (!infoEl) return;

  try {
    const { data, error } = await supabase
      .from("seasons")
      .select("*")
      .eq("status", "current")
      .single();

    if (error || !data) {
      infoEl.textContent = "No active season";
      return;
    }

    function formatDate(dateStr) {
      return new Date(dateStr).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric"
      });
    }

    infoEl.innerHTML = "";

    const title = document.createElement("span");
    title.className = "season-title";
    title.textContent = data.name;

    const dates = document.createElement("span");
    dates.className = "season-dates";

    dates.textContent =
      `${formatDate(data.start_date)} → ${formatDate(data.end_date)}`;

    infoEl.appendChild(title);
    infoEl.appendChild(document.createElement("br"));
    infoEl.appendChild(dates);

  } catch (error) {
    console.error("Season info error:", error);
    infoEl.textContent = "Unable to load season information";
  }
}

/* ================= WEEKLY TIMER ================= */

function startWeeklyTimer() {
  clearInterval(timerInterval);

  let hasReset = false;

  function getNextResetTime() {
    const now = new Date();

    const istNow = new Date(
      now.toLocaleString("en-US", {
        timeZone: "Asia/Kolkata"
      })
    );

    const resetHour = 5;
    const resetMinute = 30;

    let daysUntilMonday = (8 - istNow.getDay()) % 7;

    if (
      daysUntilMonday === 0 &&
      (
        istNow.getHours() > resetHour ||
        (
          istNow.getHours() === resetHour &&
          istNow.getMinutes() >= resetMinute
        )
      )
    ) {
      daysUntilMonday = 7;
    }

    const nextReset = new Date(istNow);

    nextReset.setDate(istNow.getDate() + daysUntilMonday);

    nextReset.setHours(resetHour, resetMinute, 0, 0);

    return nextReset;
  }

  function updateTimer() {
    const diff = getNextResetTime() - new Date();

    const infoEl = document.getElementById("infoText");

    if (!infoEl) return;

    if (diff <= 0 && !hasReset) {
      hasReset = true;
      loadWeeklyLeaderboard();
      return;
    }

    const d = Math.floor(diff / (1000 * 60 * 60 * 24));
    const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const m = Math.floor((diff / (1000 * 60)) % 60);
    const s = Math.floor((diff / 1000) % 60);

    let timeText =
      d > 1
        ? `${d} days`
        : d === 1
          ? `1 day ${h}h`
          : `${h}h ${m}m ${s}s`;

    infoEl.innerHTML = "";

    const label = document.createElement("span");
    label.className = "reset-title";
    label.textContent = "Reset In";

    const time = document.createElement("span");
    time.className = "reset-time";
    time.textContent = timeText;

    infoEl.appendChild(label);
    infoEl.appendChild(document.createElement("br"));
    infoEl.appendChild(time);
  }

  updateTimer();

  timerInterval = setInterval(updateTimer, 1000);
}

/* ================= USER RANK ================= */

async function showUserRank(fullData, requestId) {
  const rankEl = document.getElementById("userRankText");

  if (!rankEl) return;

  rankEl.textContent = "Loading...";

  try {
    const {
      data: { user },
      error: authError
    } = await supabase.auth.getUser();

    if (requestId !== leaderboardRequestId) return;

    if (authError) throw authError;

    if (!user) {
      rankEl.textContent = "Login to see your rank";
      return;
    }

    const { data: profile, error } = await supabase
      .from("profiles")
      .select("team_name")
      .eq("id", user.id)
      .single();

    if (requestId !== leaderboardRequestId) return;

    if (error) throw error;

    if (!profile?.team_name) {
      rankEl.textContent = "No team found";
      return;
    }

    const index = fullData.findIndex(
      team =>
        team.team.trim().toLowerCase() ===
        profile.team_name.trim().toLowerCase()
    );

    if (index === -1) {
      rankEl.textContent =
        currentMode === "weekly"
          ? "No participation this week"
          : "Unranked";

      return;
    }

    const rank = index + 1;

    if (rank > 10000) {
      rankEl.textContent = "Unranked";
    } else if (rank <= 1000) {
      rankEl.textContent = `#${rank}`;
    } else {
      const percent = Math.floor(rank / 1000);
      rankEl.textContent = `Top ${percent}%`;
    }

  } catch (error) {
    if (requestId !== leaderboardRequestId) return;

    console.error("User rank error:", error);
    rankEl.textContent = "Unable to load rank";
  }
}

/* ================= SKELETON ================= */

function showLeaderboardSkeleton(rows = 10) {
  const container = document.getElementById("leaderboardContainer");

  if (!container) return;

  container.innerHTML = "";

  for (let i = 0; i < rows; i++) {
    const row = document.createElement("div");

    row.className = "leaderboard-row";
    row.style.animationDelay = `${i * 30}ms`;

    ["sk-rank", "sk-team", "sk-small", "sk-small"].forEach(cls => {
      const span = document.createElement("span");

      span.className = `skeleton ${cls}`;

      row.appendChild(span);
    });

    container.appendChild(row);
  }
}

/* ================= IST WEEK RANGE ================= */

// Monday 05:30 IST to the following Monday 05:29:59.999 IST.

function getISTWeekRange() {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

  const RESET_HOUR = 5;
  const RESET_MINUTE = 30;

  const nowUTC = new Date();

  const istNow = new Date(
    nowUTC.getTime() + IST_OFFSET_MS
  );

  const resetMinutesOfDay =
    RESET_HOUR * 60 + RESET_MINUTE;

  const istMinutesOfDay =
    istNow.getUTCHours() * 60 +
    istNow.getUTCMinutes();

  if (istMinutesOfDay < resetMinutesOfDay) {
    istNow.setUTCDate(istNow.getUTCDate() - 1);
  }

  const dayOfWeek = istNow.getUTCDay();

  const daysFromMonday =
    dayOfWeek === 0 ? 6 : dayOfWeek - 1;

  const monday = new Date(istNow);

  monday.setUTCDate(
    istNow.getUTCDate() - daysFromMonday
  );

  monday.setUTCHours(
    RESET_HOUR,
    RESET_MINUTE,
    0,
    0
  );

  const startUTC = new Date(
    monday.getTime() - IST_OFFSET_MS
  );

  const endUTC = new Date(
    startUTC.getTime() +
    7 * 24 * 60 * 60 * 1000 -
    1
  );

  return {
    start: startUTC.toISOString(),
    end: endUTC.toISOString()
  };
}
